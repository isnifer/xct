import Foundation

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

  public init(root: URL, reporter: Reporter, passthroughArguments: [String] = []) {
    self.root = root
    self.reporter = reporter
    self.passthroughArguments = passthroughArguments
  }

  public func run(_ run: TestRun, on device: Device, options: RunOptions) throws -> RunReport {
    let coverage = options.coverage || run.coverage.enabled
    let setup = try prepare(run, device, coverage: coverage)
    reporter.runStarted(
      name: run.name, scheme: setup.scheme, destination: setup.destination.label,
      slowTestThreshold: Double(run.slowTestThreshold) / 1000)
    var report = RunReport(
      name: "\(run.name) · \(device.name)", scheme: setup.scheme, destination: setup.destination.label, outcome: .passed,
      buildDuration: 0, testDuration: 0, tests: [], errors: [], logPath: "", resultBundlePath: nil)

    guard try build(setup, into: &report) else { return report }

    var onlyTesting: [String] = []
    if !options.filters.isEmpty {
      let selected = TestEnumeration.select(try enumerate(setup), matching: options.filters)
      guard !selected.isEmpty else {
        report.outcome = options.passWithNoTests ? .passed : .noTests
        return report
      }
      // One argument per test: the response file form (`-only-testing @file`) exists only since Xcode 27.
      onlyTesting = selected.map { "-only-testing:\($0)" }
    }

    let bundle = setup.artifacts.appending(path: "test.xcresult")
    let log = setup.artifacts.appending(path: "test.log")
    report.logPath = log.path
    report.resultBundlePath = bundle.path
    var live: [TestResult] = []
    var testEnvironment = run.testEnvironment
    if let mode = Snapshots.recordMode(update: options.updateSnapshots) { testEnvironment[Snapshots.recordVariable] = mode }
    let started = Date()
    let status = try Xcodebuild.run(
      .init(
        arguments: ["test-without-building"] + setup.arguments + onlyTesting
          + options.iterationArguments(retry: run.retry) + ["-resultBundlePath", bundle.path],
        directory: setup.directory, log: log, testEnvironment: testEnvironment),
      stream: setup.artifacts.appending(path: "test-stream.json"), warn: reporter.warn
    ) { event in
      switch event {
      case .testFinished(let test):
        // Each attempt of a retried test finishes; bail only when the last allowed attempt failed.
        let attempts = live.count { $0.id == test.id } + 1
        live.removeAll { $0.id == test.id }
        live.append(test)
        reporter.testFinished(test)
        let lastAttempt = options.repeatCount != nil || attempts > (options.retry ?? run.retry)
        return options.bail && test.status == .failed && lastAttempt
      case .suiteFinished(let target, let suite):
        reporter.suiteFinished(target: target, suite: suite)
        return false
      case .other:
        return false
      }
    }
    report.testDuration = Date().timeIntervalSince(started)

    do {
      report.tests = try ResultBundle.tests(at: bundle)
    } catch {
      // A stopped or crashed session can leave no readable bundle: the live stream is all there is, and the report
      // says so.
      report.tests = live
      report.resultBundlePath = nil
      if !Interruption.isRequested, !(options.bail && live.contains { $0.status == .failed }) {
        report.errors.append(
          Issue(
            message: "cannot read the result bundle, the report lists only what ran: \(error)",
            hint: "The tests stopped before xcodebuild finished the result bundle. The log shows why."))
      }
    }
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
    let setup = try prepare(run, device, coverage: false)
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
  }

  private func prepare(_ run: TestRun, _ device: Device, coverage: Bool) throws -> Setup {
    let (container, directory) = Schemes.location(of: run, in: root)
    let scheme = try run.scheme ?? Schemes.detect(container: container, directory: directory)
    let artifacts = Self.artifactsDirectory(root: root, run: "\(run.name)-\(device.name)")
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
      artifacts: artifacts)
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
    let status = try Xcodebuild.run(
      .init(
        arguments: ["build-for-testing"] + setup.arguments + ["-resultBundlePath", bundle.path],
        directory: setup.directory, log: log))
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
