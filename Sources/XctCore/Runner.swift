import Foundation

public struct RunOptions: Sendable {
  /// Test identifiers to run: a test runs when its `Target/Suite/test()` contains any of them.
  public var filters: [String]
  /// Stop at the first failed test.
  public var bail: Bool
  /// No matching test is a success, not a failure.
  public var passWithNoTests: Bool

  public init(filters: [String] = [], bail: Bool = false, passWithNoTests: Bool = false) {
    self.filters = filters
    self.bail = bail
    self.passWithNoTests = passWithNoTests
  }
}

/// Builds a scheme for testing, picks the tests, runs them on the destination and reports, one run at a time.
public final class Runner {
  let root: URL
  let reporter: Reporter
  private var simulatorsToShutDown: [String] = []

  public init(root: URL, reporter: Reporter) {
    self.root = root
    self.reporter = reporter
  }

  public func run(_ config: RunConfig, options: RunOptions) throws -> RunReport {
    let setup = try prepare(config)
    reporter.runStarted(name: config.name, scheme: setup.scheme, destination: setup.destination.label)
    var report = RunReport(
      name: config.name ?? setup.scheme, scheme: setup.scheme, destination: setup.destination.label, outcome: .passed,
      buildDuration: 0, testDuration: 0, tests: [], errors: [], logPath: "", resultBundlePath: nil)

    guard try build(setup, into: &report) else { return report }

    var onlyTesting: [String] = []
    if !options.filters.isEmpty {
      let selected = TestEnumeration.select(try enumerate(setup), matching: options.filters)
      guard !selected.isEmpty else {
        report.outcome = options.passWithNoTests ? .passed : .noTests
        return report
      }
      let file = setup.artifacts.appending(path: "only-testing.txt")
      try selected.joined(separator: "\n").write(to: file, atomically: true, encoding: .utf8)
      onlyTesting = ["-only-testing", "@\(file.path)"]
    }

    let bundle = setup.artifacts.appending(path: "test.xcresult")
    let log = setup.artifacts.appending(path: "test.log")
    report.logPath = log.path
    report.resultBundlePath = bundle.path
    var live: [TestResult] = []
    let started = Date()
    let status = try Xcodebuild.run(
      .init(
        arguments: ["test-without-building"] + setup.arguments + onlyTesting + ["-resultBundlePath", bundle.path],
        directory: setup.directory, log: log),
      stream: setup.artifacts.appending(path: "test-stream.json"), warn: reporter.warn
    ) { event in
      switch event {
      case .testFinished(let test):
        live.append(test)
        reporter.testFinished(test)
        return options.bail && test.status == .failed
      case .suiteFinished(let target, let suite):
        reporter.suiteFinished(target: target, suite: suite)
        return false
      case .other:
        return false
      }
    }
    report.testDuration = Date().timeIntervalSince(started)

    if let tests = try? ResultBundle.tests(at: bundle) {
      report.tests = tests
    } else {
      // An interrupted or crashed session can leave no readable bundle: the live stream is all there is.
      report.tests = live
      report.resultBundlePath = nil
    }
    let failed = report.count(.failed) > 0
    if status != 0, !failed {
      let errors = Xcodebuild.errors(inLog: log)
      report.errors = errors.isEmpty ? [Issue(message: "xcodebuild exited with \(status)")] : errors
    }
    report.outcome =
      if Interruption.isRequested { .interrupted }
      else if failed || !report.errors.isEmpty { .failed }
      else if report.tests.isEmpty, !options.passWithNoTests { .noTests }
      else { .passed }
    return report
  }

  /// The identifiers of every test of the scheme, after a build.
  public func list(_ config: RunConfig) throws -> (report: RunReport?, identifiers: [String]) {
    let setup = try prepare(config)
    reporter.runStarted(name: config.name, scheme: setup.scheme, destination: setup.destination.label)
    var report = RunReport(
      name: config.name ?? setup.scheme, scheme: setup.scheme, destination: setup.destination.label, outcome: .passed,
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

  private func prepare(_ config: RunConfig) throws -> Setup {
    let directory = config.directory.map { root.appending(path: $0) } ?? root
    var container: [String] = []
    if let project = config.project { container = ["-project", root.appending(path: project).path] }
    if let workspace = config.workspace { container = ["-workspace", root.appending(path: workspace).path] }
    let scheme = try config.scheme ?? detectScheme(container: container, directory: directory)
    let destination = try Destination.resolve(config)
    if let udid = destination.simulatorToShutDown, !simulatorsToShutDown.contains(udid) {
      simulatorsToShutDown.append(udid)
    }
    let artifacts = Self.artifactsDirectory(root: root, run: config.name ?? scheme)
    try? FileManager.default.removeItem(at: artifacts)
    try FileManager.default.createDirectory(at: artifacts, withIntermediateDirectories: true)
    return Setup(
      scheme: scheme, destination: destination, directory: directory,
      arguments: container + ["-scheme", scheme, "-destination", destination.argument] + config.xcodebuildArgs,
      artifacts: artifacts)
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
    report.errors = errors.isEmpty ? [Issue(message: "xcodebuild exited with \(status)")] : errors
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

  /// The one scheme of the container, or its `<Package>-Package` scheme that tests every target of a Swift package.
  private func detectScheme(container: [String], directory: URL) throws -> String {
    struct List: Decodable {
      struct Container: Decodable { let schemes: [String] }
      let project: Container?
      let workspace: Container?
    }
    let list = try JSONDecoder().decode(
      List.self, from: Shell.capture(["xcodebuild", "-list", "-json"] + container, in: directory))
    let schemes = list.workspace?.schemes ?? list.project?.schemes ?? []
    if schemes.count == 1 { return schemes[0] }
    let packages = schemes.filter { $0.hasSuffix("-Package") }
    if packages.count == 1 { return packages[0] }
    throw XctError.configuration(
      schemes.isEmpty
        ? "no scheme found in \(directory.path)"
        : "several schemes, pick one with --scheme or in \(ConfigFile.fileName): \(schemes.joined(separator: ", "))")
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
