import ArgumentParser
import Foundation
import XctCore

@main
struct XCT: ParsableCommand {
  static let configuration = CommandConfiguration(
    commandName: "xct",
    abstract: "Run XCTest and Swift Testing tests of Apple platform projects, like vitest.",
    discussion: """
      Runs come from the nearest xct.json, or from the options when there is none. Exit status: 0 every test passed, \
      1 a test failed or none matched, 2 the build failed, 64 bad usage, 78 bad configuration, 130 interrupted.
      """,
    version: "0.1.0",
    subcommands: [Run.self, Watch.self, List.self],
    defaultSubcommand: Run.self)
}

struct Selection: ParsableArguments {
  @Option(name: .customLong("run"), help: "A run of xct.json to use; repeat for several. Default: every run.")
  var runs: [String] = []

  @Option(help: "Scheme to test. Default: the only scheme, or the <Package>-Package scheme.") var scheme: String?
  @Option(help: "Xcode project, relative to xct.json or the current directory.") var project: String?
  @Option(help: "Xcode workspace, relative to xct.json or the current directory.") var workspace: String?
  @Option(help: "Directory xcodebuild runs in, e.g. of a Swift package.") var directory: String?
  @Option(help: "macOS, iOS, tvOS, watchOS or visionOS. Default: macOS.") var platform: String?
  @Option(help: "Simulator device type, e.g. \"iPhone 17 Pro\".") var device: String?
  @Option(help: "Simulator runtime version, e.g. 18.3. Default: the newest installed.") var os: String?
  @Option(help: "A simulator of its own by name; created from --device and --os when missing.") var simulator: String?
  @Option(help: "A raw xcodebuild -destination; wins over the options above.") var destination: String?

  /// Arguments after `--`, for xcodebuild. ArgumentParser allows no positional argument after the filters, so it
  /// passes these as filters too: `split` takes them back.
  static let xcodebuildArgs: [String] =
    CommandLine.arguments.firstIndex(of: "--").map { Array(CommandLine.arguments[($0 + 1)...]) } ?? []

  static func split(_ filters: [String]) -> [String] { Array(filters.dropLast(xcodebuildArgs.count)) }

  func configs() throws -> (root: URL, runs: [RunConfig]) {
    let options = RunConfig(
      project: project, workspace: workspace, directory: directory, scheme: scheme,
      platform: try platform.map(Platform.init(parsing:)), device: device, os: os, simulator: simulator,
      destination: destination, xcodebuildArgs: Self.xcodebuildArgs)
    let current = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    guard let file = try ConfigFile.find(from: current) else {
      guard runs.isEmpty else { throw XctError.configuration("--run needs an \(ConfigFile.fileName)") }
      return (current, [options])
    }
    let unknown = runs.filter { name in !file.runs.contains { $0.name == name } }
    guard unknown.isEmpty else {
      throw XctError.configuration(
        "\(ConfigFile.fileName) has no run \(unknown.joined(separator: ", ")); it has: "
          + file.runs.compactMap(\.name).joined(separator: ", "))
    }
    let chosen = runs.isEmpty ? file.runs : file.runs.filter { runs.contains($0.name ?? "") }
    return (file.directory, chosen.map { $0.overridden(by: options) })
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

  @Argument(help: "Run only tests whose Target/Suite/test() contains one of these. Arguments after -- go to xcodebuild.") var filters: [String] = []
  @OptionGroup var selection: Selection
  @OptionGroup var output: Output
  @Flag(help: "Stop at the first failed test.") var bail = false
  @Flag(help: "Exit with 0 when no test matches.") var passWithNoTests = false

  func run() throws {
    Interruption.install()
    let (root, configs) = try withExitCodes { try selection.configs() }
    let reporter = output.make()
    let runner = Runner(root: root, reporter: reporter)
    defer { runner.shutDownSimulators() }
    let reports = try runAll(
      configs, runner: runner, reporter: reporter,
      options: RunOptions(filters: Selection.split(filters), bail: bail, passWithNoTests: passWithNoTests))
    reporter.finished(reports)
    throw ExitCode(reports.map(\.outcome.exitCode).max() ?? 0)
  }
}

struct Watch: ParsableCommand {
  static let configuration = CommandConfiguration(abstract: "Run the tests, then again on every file change.")

  @Argument(help: "Run only tests whose Target/Suite/test() contains one of these. Arguments after -- go to xcodebuild.") var filters: [String] = []
  @OptionGroup var selection: Selection
  @OptionGroup var output: Output

  func run() throws {
    Interruption.install()
    let (root, configs) = try withExitCodes { try selection.configs() }
    let reporter = output.make()
    let runner = Runner(root: root, reporter: reporter)
    defer { runner.shutDownSimulators() }
    let watcher = try withExitCodes { try FileWatcher(directory: root) }
    let style = Style.detect()
    while true {
      let reports = try runAll(configs, runner: runner, reporter: reporter, options: RunOptions(filters: Selection.split(filters)))
      reporter.finished(reports)
      if Interruption.isRequested { throw ExitCode(130) }
      FileHandle.standardError.write(Data("\n\(style.colors ? "\u{1B}[2m" : "")waiting for file changes, Ctrl-C to exit\(style.colors ? "\u{1B}[0m" : "")\n".utf8))
      while !watcher.consumeChange() {
        if Interruption.isRequested { throw ExitCode(130) }
        usleep(200_000)
      }
      if style.colors { print("\u{1B}[2J\u{1B}[H", terminator: "") }
    }
  }
}

struct List: ParsableCommand {
  static let configuration = CommandConfiguration(abstract: "Build and print the identifiers of the tests, one per line.")

  @Argument(help: "Only identifiers that contain one of these. Arguments after -- go to xcodebuild.") var filters: [String] = []
  @OptionGroup var selection: Selection

  func run() throws {
    Interruption.install()
    let (root, configs) = try withExitCodes { try selection.configs() }
    let reporter = TextReporter(style: .detect(), verbose: false) { FileHandle.standardError.write(Data(($0 + "\n").utf8)) }
    let runner = Runner(root: root, reporter: reporter)
    defer { runner.shutDownSimulators() }
    for config in configs {
      let (failure, identifiers) = try withExitCodes { try runner.list(config) }
      if let failure {
        reporter.runFinished(failure)
        throw ExitCode(failure.outcome.exitCode)
      }
      let filters = Selection.split(filters)
      let shown = filters.isEmpty ? identifiers : TestEnumeration.select(identifiers, matching: filters)
      shown.forEach { print($0) }
    }
  }
}

private func runAll(_ configs: [RunConfig], runner: Runner, reporter: Reporter, options: RunOptions) throws
  -> [RunReport]
{
  var reports: [RunReport] = []
  for config in configs {
    let report = try withExitCodes { try runner.run(config, options: options) }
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
    case .configuration: throw ExitCode(78)
    case .tool, .unexpectedOutput: throw ExitCode(70)
    }
  }
}
