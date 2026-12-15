import ArgumentParser
import Foundation
import XctCore

@main
struct XCT: ParsableCommand {
  static let configuration = CommandConfiguration(
    commandName: "xct",
    abstract: "Run XCTest and Swift Testing tests of Apple platform projects, like vitest.",
    discussion: """
      The devices and runs come from the nearest xct.config.json; xct doctor checks it. Exit status: 0 every test \
      passed, 1 a test failed or none matched, 2 the build failed, 64 bad usage, 70 a tool failed, 78 bad \
      configuration, 130 interrupted.
      """,
    version: "0.3.0",
    subcommands: [Run.self, Watch.self, List.self, Doctor.self],
    defaultSubcommand: Run.self)
}

struct Selection: ParsableArguments {
  @Option(name: .customLong("run"), help: "Only this run of the configuration; repeat for several.")
  var runs: [String] = []

  @Option(name: .customLong("device"), help: "Only on this device of the configuration; repeat for several.")
  var devices: [String] = []

  /// Arguments after `--`, for xcodebuild. ArgumentParser allows no positional argument after the filters, so it
  /// passes these as filters too: `split` takes them back.
  static let xcodebuildArgs: [String] =
    CommandLine.arguments.firstIndex(of: "--").map { Array(CommandLine.arguments[($0 + 1)...]) } ?? []

  static func split(_ filters: [String]) -> [String] { Array(filters.dropLast(xcodebuildArgs.count)) }

  /// The runs to make, each on each of its chosen devices, in the order of the configuration.
  func plan() throws -> (config: XctConfig, steps: [(run: TestRun, device: Device)]) {
    let current = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    guard let file = XctConfig.find(from: current) else {
      throw XctError.configuration(
        "no \(XctConfig.fileName) in \(current.path) or above; it names the devices and runs, see the README")
    }
    let config = try XctConfig.load(file)
    if let unknown = runs.first(where: { name in !config.runs.contains { $0.name == name } }) {
      throw XctError.configuration(
        "no run \"\(unknown)\"; runs: \(config.runs.map(\.name).joined(separator: ", "))")
    }
    if let unknown = devices.first(where: { config.devices[$0] == nil }) {
      throw XctError.configuration(
        "no device \"\(unknown)\"; devices: \(config.devices.keys.sorted().joined(separator: ", "))")
    }
    let steps = config.runs.filter { runs.isEmpty || runs.contains($0.name) }.flatMap { run in
      run.devices.filter { devices.isEmpty || devices.contains($0) }.compactMap { name in
        config.devices[name].map { (run: run, device: $0) }
      }
    }
    guard !steps.isEmpty else {
      throw XctError.configuration("no chosen run tests on \(devices.joined(separator: ", "))")
    }
    return (config, steps)
  }
}

struct Output: ParsableArguments {
  enum Kind: String, ExpressibleByArgument, CaseIterable { case `default`, verbose, json }

  @Option(help: "default: a line per suite; verbose: a line per test; json: one JSON document on standard output.")
  var reporter: Kind = .default

  func make() -> Reporter {
    switch reporter {
    case .default: TextReporter(style: .detect(), verbose: false)
    case .verbose: TextReporter(style: .detect(), verbose: true)
    case .json: JSONReporter()
    }
  }
}

struct Run: ParsableCommand {
  static let configuration = CommandConfiguration(abstract: "Build and run the tests once (the default).")

  @Argument(
    help: "Run only tests whose Target/Suite/test() contains one of these. Arguments after -- go to xcodebuild.")
  var filters: [String] = []
  @OptionGroup var selection: Selection
  @OptionGroup var output: Output
  @Flag(help: "Stop at the first failed test.") var bail = false
  @Flag(help: "Exit with 0 when no test matches.") var passWithNoTests = false

  func run() throws {
    Interruption.install()
    let plan = try withExitCodes { try selection.plan() }
    let (config, steps) = (plan.config, plan.steps)
    let reporter = output.make()
    let runner = Runner(root: config.directory, reporter: reporter, passthroughArguments: Selection.xcodebuildArgs)
    defer { runner.shutDownSimulators() }
    let reports = try runAll(
      steps, runner: runner, reporter: reporter,
      options: RunOptions(filters: Selection.split(filters), bail: bail, passWithNoTests: passWithNoTests))
    reporter.finished(reports)
    throw ExitCode(reports.map { $0.outcome.exitCode }.max() ?? 0)
  }
}

struct Watch: ParsableCommand {
  static let configuration = CommandConfiguration(abstract: "Run the tests, then again on every file change.")

  @Argument(
    help: "Run only tests whose Target/Suite/test() contains one of these. Arguments after -- go to xcodebuild.")
  var filters: [String] = []
  @OptionGroup var selection: Selection
  @OptionGroup var output: Output

  func run() throws {
    Interruption.install()
    let plan = try withExitCodes { try selection.plan() }
    let (config, steps) = (plan.config, plan.steps)
    let reporter = output.make()
    let runner = Runner(root: config.directory, reporter: reporter, passthroughArguments: Selection.xcodebuildArgs)
    defer { runner.shutDownSimulators() }
    let watcher = try withExitCodes { try FileWatcher(directory: config.directory) }
    let style = Style.detect()
    while true {
      let reports = try runAll(
        steps, runner: runner, reporter: reporter, options: RunOptions(filters: Selection.split(filters)))
      reporter.finished(reports)
      if Interruption.isRequested { throw ExitCode(130) }
      FileHandle.standardError.write(Data("\n\(style.dim("waiting for file changes, Ctrl-C to exit"))\n".utf8))
      while !watcher.consumeChange() {
        if Interruption.isRequested { throw ExitCode(130) }
        usleep(200_000)
      }
      if style.colors { print("\u{1B}[2J\u{1B}[H", terminator: "") }
    }
  }
}

struct List: ParsableCommand {
  static let configuration = CommandConfiguration(
    abstract: "Build and print the identifiers of the tests, one per line, from the first chosen device of each run.")

  @Argument(help: "Only identifiers that contain one of these. Arguments after -- go to xcodebuild.")
  var filters: [String] = []
  @OptionGroup var selection: Selection

  func run() throws {
    Interruption.install()
    let plan = try withExitCodes { try selection.plan() }
    let (config, steps) = (plan.config, plan.steps)
    let reporter = TextReporter(style: .detect(), verbose: false) { FileHandle.standardError.write(Data(($0 + "\n").utf8)) }
    let runner = Runner(root: config.directory, reporter: reporter, passthroughArguments: Selection.xcodebuildArgs)
    defer { runner.shutDownSimulators() }
    let filters = Selection.split(filters)
    var listed = Set<String>()
    for (run, device) in steps where listed.insert(run.name).inserted {
      let (failure, identifiers) = try withExitCodes { try runner.list(run, on: device) }
      if let failure {
        reporter.runFinished(failure)
        throw ExitCode(failure.outcome.exitCode)
      }
      let shown = filters.isEmpty ? identifiers : TestEnumeration.select(identifiers, matching: filters)
      shown.forEach { print($0) }
    }
  }
}

struct Doctor: ParsableCommand {
  static let configuration = CommandConfiguration(
    abstract: "Check xct.config.json and that this Mac has what it names: Xcode, runtimes, models, devices, schemes.")

  func run() throws {
    let current = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    let style = Style.detect()
    guard let file = XctConfig.find(from: current) else {
      print(" \(style.red("×")) no \(XctConfig.fileName) in \(current.path) or above")
      throw ExitCode(78)
    }
    print(style.dim(" \(file.path)"))
    let checks = XctCore.Doctor.check(file: file)
    for check in checks {
      let mark =
        switch check.level {
        case .ok: style.green("✓")
        case .warning: style.yellow("!")
        case .failure: style.red("×")
        }
      print(" \(mark) \(check.subject): \(check.message)")
    }
    let failures = checks.count { $0.level == .failure }
    print(failures == 0 ? style.green("\n ready") : style.red("\n \(failures) problem\(failures == 1 ? "" : "s")"))
    throw ExitCode(failures == 0 ? 0 : 78)
  }
}

private func runAll(
  _ steps: [(run: TestRun, device: Device)], runner: Runner, reporter: Reporter, options: RunOptions
) throws -> [RunReport] {
  var reports: [RunReport] = []
  for (run, device) in steps {
    let report = try withExitCodes { try runner.run(run, on: device, options: options) }
    reporter.runFinished(report)
    reports.append(report)
    if report.outcome == .interrupted || (options.bail && report.outcome != .passed) { break }
  }
  return reports
}

/// Configuration errors exit with 78 (EX_CONFIG), failing tools with 70 (EX_SOFTWARE), each with its message.
private func withExitCodes<T>(_ body: () throws -> T) throws -> T {
  do { return try body() } catch let error as XctError {
    FileHandle.standardError.write(Data("xct: \(error)\n".utf8))
    switch error {
    case .configuration, .invalidConfiguration: throw ExitCode(78)
    case .tool, .unexpectedOutput: throw ExitCode(70)
    }
  }
}
