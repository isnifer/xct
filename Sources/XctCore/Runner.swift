import Foundation
import Synchronization

public struct RunOptions: Sendable {
  /// Test identifiers to run: a test runs when its `Target/Suite/test()` contains any of them.
  public var filters: [String]
  /// Stop at the first failed test.
  public var bail: Bool
  /// No matching test is a success, not a failure.
  public var passWithNoTests: Bool
  /// Rewrite snapshots that do not match their reference.
  public var updateSnapshots: Bool
  /// Attempts after a failure, over the run's own `retry`.
  public var retry: Int?
  /// Run each test up to this many times, stopping at its first failure: a hunt for flaky tests.
  public var repeatCount: Int?
  /// Measure line coverage, also when the run's coverage is not enabled.
  public var coverage: Bool
  /// Which pass over every test this is, with `--iterations`: each keeps its own logs and result bundles.
  public var iteration: Int?

  public init(
    filters: [String] = [], bail: Bool = false, passWithNoTests: Bool = false, updateSnapshots: Bool = false,
    retry: Int? = nil, repeatCount: Int? = nil, coverage: Bool = false
  ) {
    self.coverage = coverage
    self.filters = filters
    self.bail = bail
    self.passWithNoTests = passWithNoTests
    self.updateSnapshots = updateSnapshots
    self.retry = retry
    self.repeatCount = repeatCount
  }

  /// xcodebuild's arguments for retries and repeats; xcodebuild refuses both at once.
  func iterationArguments(retry runRetry: Int) -> [String] {
    if let repeatCount { return ["-run-tests-until-failure", "-test-iterations", String(repeatCount)] }
    let retry = self.retry ?? runRetry
    return retry > 0 ? ["-retry-tests-on-failure", "-test-iterations", String(retry + 1)] : []
  }
}

/// Builds a scheme for testing, picks the tests, runs them on the destination and reports, one run at a time.
public final class Runner {
  let root: URL
  let reporter: Reporter
  /// The arguments after `--` on the command line, for every xcodebuild call.
  let passthroughArguments: [String]
  private var simulatorsToShutDown: [String] = []
  /// Devices test at once, but the builds of one xct take turns: they share the build folder, and xcodebuild already
  /// uses every core.
  private static let buildTurn = Mutex(())

  public init(root: URL, reporter: Reporter, passthroughArguments: [String] = []) {
    self.root = root
    self.reporter = reporter
    self.passthroughArguments = passthroughArguments
  }

  public func run(_ run: TestRun, on device: Device, options: RunOptions) throws -> RunReport {
    let coverage = options.coverage || run.coverage.enabled
    let setup = try prepare(run, device, coverage: coverage, iteration: options.iteration)
    reporter.runStarted(
      name: run.name + (options.iteration.map { " · iteration \($0)" } ?? ""), scheme: setup.scheme, destination: setup.destination.label,
      slowTestThreshold: Double(run.slowTestThreshold) / 1000)
    var report = RunReport(
      name: "\(run.name) · \(device.name)", scheme: setup.scheme, destination: setup.destination.label, outcome: .passed,
      buildDuration: 0, testDuration: 0, tests: [], errors: [], logPath: "", resultBundlePath: nil)
    report.iteration = options.iteration

    guard try build(setup, into: &report) else { return report }

    var selected: [String]?
    if !options.filters.isEmpty {
      let matching = TestEnumeration.select(try enumerate(setup), matching: options.filters)
      guard !matching.isEmpty else {
        report.outcome = options.passWithNoTests ? .passed : .noTests
        return report
      }
      selected = matching
    }
    // Workers: copies of the simulator, each testing its share of the suites. nil tests the whole scheme.
    var shards: [[String]?] = [selected]
    var destinations = [setup.destination]
    if case .simulator = device.kind, run.workers > 1 {
      shards = Self.split(try selected ?? enumerate(setup), into: run.workers, durations: Timings.load(of: setup.timings))
      while destinations.count < shards.count {
        let next = try Destination.resolve(device, taken: Set(destinations.compactMap(\.simulatorToShutDown)))
        if let udid = next.simulatorToShutDown, !simulatorsToShutDown.contains(udid) { simulatorsToShutDown.append(udid) }
        destinations.append(next)
      }
    }

    let bundle = setup.artifacts.appending(path: "test.xcresult")
    let log = setup.artifacts.appending(path: "test.log")
    report.logPath = log.path
    report.resultBundlePath = bundle.path
    var testEnvironment = run.testEnvironment
    if let mode = Snapshots.recordMode(update: options.updateSnapshots) { testEnvironment[Snapshots.recordVariable] = mode }
    let (workShards, workDestinations, environment, single) = (shards, destinations, testEnvironment, shards.count == 1)
    let live = Mutex<[TestResult]>([])
    let statuses = Mutex<[Int32]>([])
    let failure = Mutex<(any Error)?>(nil)
    let stop = Atomic<Bool>(false)
    let reporting = Mutex(())
    // Used under `reporting` only.
    nonisolated(unsafe) let reporter = self.reporter
    let started = Date()
    DispatchQueue.concurrentPerform(iterations: shards.count) { index in
      var arguments = setup.arguments
      if let at = arguments.firstIndex(of: "-destination") { arguments[at + 1] = workDestinations[index].argument }
      // One argument per test: the response file form (`-only-testing @file`) exists only since Xcode 27.
      let onlyTesting = workShards[index].map { $0.map { "-only-testing:\($0)" } } ?? []
      let name = single ? "test" : "test-\(index + 1)"
      do {
        let status = try Xcodebuild.run(
          .init(
            // xcodebuild collects a sysdiagnose on a failure by default, which holds the run up to 10 minutes.
            arguments: ["test-without-building"] + arguments + onlyTesting
              + (arguments.contains("-collect-test-diagnostics") ? [] : ["-collect-test-diagnostics", "never"])
              + options.iterationArguments(retry: run.retry)
              + ["-resultBundlePath", setup.artifacts.appending(path: "\(name).xcresult").path],
            directory: setup.directory, log: setup.artifacts.appending(path: "\(name).log"),
            testEnvironment: environment),
          stream: setup.artifacts.appending(path: "\(name)-stream.json"),
          warn: { message in reporting.withLock { _ in reporter.warn(message) } }
        ) { event in
          switch event {
          case .testFinished(let test):
            // Each attempt of a retried test finishes; bail only when the last allowed attempt failed.
            let attempts = live.withLock { live in
              let attempts = live.count { $0.id == test.id } + 1
              live.removeAll { $0.id == test.id }
              live.append(test)
              return attempts
            }
            reporting.withLock { _ in reporter.testFinished(test) }
            let lastAttempt = options.repeatCount != nil || attempts > (options.retry ?? run.retry)
            if options.bail && test.status == .failed && lastAttempt { stop.store(true, ordering: .relaxed) }
          case .suiteFinished(let target, let suite):
            reporting.withLock { _ in reporter.suiteFinished(target: target, suite: suite) }
          case .other:
            break
          }
          return stop.load(ordering: .relaxed)
        }
        statuses.withLock { $0.append(status) }
      } catch {
        failure.withLock { $0 = $0 ?? error }
      }
    }
    if let error = failure.withLock({ $0 }) { throw error }
    let status = statuses.withLock { $0.first { $0 != 0 } ?? 0 }
    report.testDuration = Date().timeIntervalSince(started)
    if !single { try Self.merge(shards: shards.count, labels: destinations.map { $0.label }, in: setup.artifacts) }

    do {
      report.tests = try ResultBundle.tests(at: bundle)
      let failed = report.tests.filter { $0.status == .failed }
      if !failed.isEmpty {
        do {
          let files = try ResultBundle.exportAttachments(
            of: failed, bundle: bundle, into: setup.artifacts.appending(path: "attachments"))
          for index in report.tests.indices { report.tests[index].attachments = files[report.tests[index].id] ?? [] }
        } catch {
          reporter.warn("cannot export the attachments of the failed tests: \(error)")
        }
      }
    } catch {
      // A stopped or crashed session can leave no readable bundle: the live stream is all there is, and the report
      // says so.
      report.tests = live.withLock { $0 }
      report.resultBundlePath = nil
      if !Interruption.isRequested, !(options.bail && report.tests.contains { $0.status == .failed }) {
        report.errors.append(
          Issue(
            message: "cannot read the result bundle, the report lists only what ran: \(error)",
            hint: "The tests stopped before xcodebuild finished the result bundle. The log shows why."))
      }
    }
    Timings.save(report.tests, of: setup.timings)
    LastFailed.save(report.tests, of: LastFailed.file(root: root, run: run.name, device: device.name))
    if coverage, let bundle = report.resultBundlePath {
      do {
        let measured = try CoverageReport.read(
          bundle: URL(fileURLWithPath: bundle), testTargets: Set(report.tests.map(\.target)),
          only: run.coverage.targets, threshold: run.coverage.lines)
        report.coverage = measured
        if !measured.meetsThreshold, let threshold = measured.threshold {
          report.errors.append(
            Issue(
              message: String(format: "line coverage %.2f%% is below the %g%% of coverage.lines", measured.percent, threshold),
              hint: "Test the uncovered code, or lower the run's coverage.lines."))
        }
      } catch {
        report.errors.append(
          Issue(
            message: "cannot read the coverage of \(bundle): \(error)",
            hint: "The tests ran without coverage data; the log shows whether xcodebuild enabled it."))
      }
    }
    report.snapshots = SnapshotSummary(report.tests)
    let failedBeforeSnapshots = report.count(.failed)
    report.tests = report.tests.map(Snapshots.settle)
    let failed = report.count(.failed) > 0
    // xcodebuild exits nonzero for the tests the library failed for recording a snapshot; that is no error.
    if status != 0, failedBeforeSnapshots == 0 {
      let errors = Xcodebuild.errors(inLog: log)
      report.errors += errors.isEmpty ? [Issue(message: "xcodebuild exited with \(status)", hint: "xct found no reason in its output. The log shows why.")] : errors
    }
    report.tests = report.tests.map { test in
      var annotated = test
      annotated.issues = test.issues.map(Hints.annotate)
      return annotated
    }
    report.errors = report.errors.map(Hints.annotate)
    report.outcome =
      if Interruption.isRequested { .interrupted }
      else if failed || !report.errors.isEmpty { .failed }
      else if report.tests.isEmpty, !options.passWithNoTests { .noTests }
      else { .passed }
    return report
  }

  /// The identifiers of every test of the scheme, after a build.
  public func list(_ run: TestRun, on device: Device) throws -> (report: RunReport?, identifiers: [String]) {
    let setup = try prepare(run, device, coverage: false, iteration: nil)
    reporter.runStarted(
      name: run.name, scheme: setup.scheme, destination: setup.destination.label,
      slowTestThreshold: Double(run.slowTestThreshold) / 1000)
    var report = RunReport(
      name: "\(run.name) · \(device.name)", scheme: setup.scheme, destination: setup.destination.label, outcome: .passed,
      buildDuration: 0, testDuration: 0, tests: [], errors: [], logPath: "", resultBundlePath: nil)
    guard try build(setup, into: &report) else { return (report, []) }
    return (nil, try enumerate(setup))
  }

  /// Simulators xct booted stay up across the runs and watch cycles of one xct process, and go down when it ends.
  public func shutDownSimulators() {
    for udid in simulatorsToShutDown { _ = try? Shell.capture(["simctl", "shutdown", udid]) }
    simulatorsToShutDown = []
  }

  private struct Setup {
    let scheme: String
    let destination: Destination
    let directory: URL
    /// The container, scheme, destination and the run's own xcodebuild arguments.
    let arguments: [String]
    let artifacts: URL
    /// The durations of the tests in the last runs of this run on this device, for splitting the suites.
    let timings: URL
  }

  private func prepare(_ run: TestRun, _ device: Device, coverage: Bool, iteration: Int?) throws -> Setup {
    let (container, directory) = Schemes.location(of: run, in: root)
    let scheme = try run.scheme ?? Schemes.detect(container: container, directory: directory)
    let artifacts = Self.artifactsDirectory(
      root: root, run: "\(run.name)-\(device.name)" + (iteration.map { "-iteration-\($0)" } ?? ""))
    try? FileManager.default.removeItem(at: artifacts)
    try FileManager.default.createDirectory(at: artifacts, withIntermediateDirectories: true)
    let destination = try Destination.resolve(device)
    destination.copyNote.map(reporter.warn)
    if let udid = destination.simulatorToShutDown, !simulatorsToShutDown.contains(udid) {
      simulatorsToShutDown.append(udid)
    }
    let arguments = container + ["-scheme", scheme, "-destination", destination.argument]
      + (coverage ? ["-enableCodeCoverage", "YES"] : []) + run.xcodebuildArgs + passthroughArguments
    return Setup(
      scheme: scheme, destination: destination, directory: directory,
      arguments: arguments + buildFolder(of: ([directory.path] + container).joined(separator: " "), arguments: arguments),
      artifacts: artifacts,
      timings: Self.artifactsDirectory(root: root, run: "timings").appending(path: "\(run.name)-\(device.name).json"))
  }

  /// The standard DerivedData when no other xct builds this project, else a folder of this copy in xct's caches, reused
  /// by later runs that find the same copy free. A `-derivedDataPath` of the configuration or the command line wins.
  private func buildFolder(of project: String, arguments: [String]) -> [String] {
    guard !arguments.contains("-derivedDataPath") else { return [] }
    for copy in 1... where Locks.acquire("build \(copy) \(project)") {
      return copy == 1
        ? [] : ["-derivedDataPath", Self.artifactsDirectory(root: root, run: "derived data \(copy)").path]
    }
    fatalError("unreachable: the copies never run out")
  }

  /// Builds for testing; on a failure fills the report with the build errors and returns false.
  private func build(_ setup: Setup, into report: inout RunReport) throws -> Bool {
    reporter.building()
    let bundle = setup.artifacts.appending(path: "build.xcresult")
    let log = setup.artifacts.appending(path: "build.log")
    let started = Date()
    let status = try Self.buildTurn.withLock { _ in
      try Xcodebuild.run(
        .init(
          arguments: ["build-for-testing"] + setup.arguments + ["-resultBundlePath", bundle.path],
          directory: setup.directory, log: log))
    }
    report.buildDuration = Date().timeIntervalSince(started)
    report.logPath = log.path
    if Interruption.isRequested {
      report.outcome = .interrupted
      return false
    }
    guard status != 0 else { return true }
    var errors = (try? ResultBundle.buildErrors(at: bundle)) ?? []
    if errors.isEmpty { errors = Xcodebuild.errors(inLog: log) }
    report.errors = (errors.isEmpty ? [Issue(message: "xcodebuild exited with \(status)", hint: "xct found no reason in its output. The log shows why.")] : errors).map(Hints.annotate)
    report.outcome = .buildFailed
    report.resultBundlePath = FileManager.default.fileExists(atPath: bundle.path) ? bundle.path : nil
    return false
  }

  private func enumerate(_ setup: Setup) throws -> [String] {
    let output = setup.artifacts.appending(path: "tests.json")
    let log = setup.artifacts.appending(path: "enumerate.log")
    let status = try Xcodebuild.run(
      .init(
        arguments: ["test-without-building"] + setup.arguments + [
          "-enumerate-tests", "-test-enumeration-format", "json", "-test-enumeration-output-path", output.path,
        ], directory: setup.directory, log: log))
    guard status == 0 else {
      let errors = Xcodebuild.errors(inLog: log).map(\.message).joined(separator: "\n")
      throw XctError.tool(command: "xcodebuild -enumerate-tests", status: status, output: errors + "\nlog: \(log.path)")
    }
    return try TestEnumeration.identifiers(from: Data(contentsOf: output))
  }

  /// The suites (a test's identifier without its last part) split between `workers` shards, the longest first, each to
  /// the shard with the least time so far, as vitest sequences files by their cached durations. A test without a
  /// duration counts as the mean of the known ones.
  static func split(_ identifiers: [String], into workers: Int, durations: [String: Double]) -> [[String]] {
    let suites = Dictionary(grouping: identifiers) { $0.split(separator: "/").dropLast().joined(separator: "/") }
    let known = identifiers.compactMap { durations[$0] }
    let unknown = known.isEmpty ? 1 : known.reduce(0, +) / Double(known.count)
    let weighed: [(suite: String, tests: [String], time: Double)] = suites.map { suite, tests in
      (suite, tests, tests.reduce(0.0) { $0 + (durations[$1] ?? unknown) })
    }.sorted { $0.time == $1.time ? $0.suite < $1.suite : $0.time > $1.time }
    var shards = Array(repeating: (tests: [String](), time: 0.0), count: min(workers, suites.count))
    for (_, tests, time) in weighed {
      let lightest = shards.indices.min { shards[$0].time < shards[$1].time }!
      shards[lightest].tests += tests
      shards[lightest].time += time
    }
    return shards.map(\.tests)
  }

  /// The workers' result bundles merged into test.xcresult and their logs into test.log, so the rest of the report reads
  /// one run.
  private static func merge(shards: Int, labels: [String], in artifacts: URL) throws {
    let bundles = (1...shards).map { artifacts.appending(path: "test-\($0).xcresult") }
      .filter { FileManager.default.fileExists(atPath: $0.path) }
    let bundle = artifacts.appending(path: "test.xcresult")
    if bundles.count == 1 {
      try FileManager.default.moveItem(at: bundles[0], to: bundle)
    } else if bundles.count > 1 {
      _ = try Shell.capture(["xcresulttool", "merge", "--output-path", bundle.path] + bundles.map(\.path))
    }
    var log = Data()
    for (index, label) in labels.enumerated() {
      log += Data("==== worker \(index + 1): \(label)\n".utf8)
      log += (try? Data(contentsOf: artifacts.appending(path: "test-\(index + 1).log"))) ?? Data()
    }
    try log.write(to: artifacts.appending(path: "test.log"))
  }

  /// `~/Library/Caches/xct/<root>-<hash>/<run>`: the last run's logs and result bundles, replaced by the next run.
  static func artifactsDirectory(root: URL, run: String) -> URL {
    var hash: UInt64 = 0xcbf2_9ce4_8422_2325
    for byte in root.standardizedFileURL.path.utf8 {
      hash = (hash ^ UInt64(byte)) &* 0x100_0000_01b3
    }
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let safeRun = run.map { $0.isLetter || $0.isNumber || $0 == "-" ? $0 : "_" }
    return caches.appending(path: "xct/\(root.lastPathComponent)-\(String(hash, radix: 16).prefix(8))/\(String(safeRun))")
  }
}
