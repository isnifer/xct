import ArgumentParser
import Foundation
import Synchronization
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
    version: "0.16.2",
    subcommands: [Run.self, Watch.self, List.self, Sim.self, Doctor.self, Init.self],
    defaultSubcommand: Run.self)

  /// Every line out as soon as it is written, into a pipe too (`| tee`, CI logs), where stdout is block-buffered.
  static func main() {
    setvbuf(stdout, nil, _IOLBF, 0)
    main(nil)
  }
}

struct Selection: ParsableArguments {
  @Option(name: .customLong("run"), help: "Only this run of the configuration; repeat for several.")
  var runs: [String] = []

  @Option(
    name: .customLong("device"),
    help: "Only on this device of the configuration, physical ones included; repeat for several.")
  var devices: [String] = []

  @Flag(help: "Also on the physical devices of the chosen runs. Without it, and without --device, xct tests on this Mac and simulators only.")
  var physical = false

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
    return (config, try config.steps(runs: runs, devices: devices, physical: physical))
  }
}

struct Output: ParsableArguments {
  enum Kind: String, ExpressibleByArgument, CaseIterable {
    case `default`, verbose, minimal, agent, json, junit
    case githubActions = "github-actions"
  }

  @Option(
    help: """
      default: a line per suite; verbose: a line per test; minimal (or agent): only the failures and the counts, \
      the default when an AI coding agent runs xct; json: one JSON document; junit: JUnit XML; github-actions: \
      failures as annotations. Repeat for several. On GitHub Actions, github-actions is added.
      """)
  var reporter: [Kind] = []

  @Option(
    name: .customLong("output-file"),
    help: "Where a json or junit reporter writes instead of standard output, as <reporter>=<path>; repeatable.")
  var outputFiles: [String] = []

  /// `tag`: the device, before the live lines, when several devices test at once.
  func make(tag: String? = nil) throws -> Reporter {
    var files: [Kind: String] = [:]
    for entry in outputFiles {
      let parts = entry.split(separator: "=", maxSplits: 1).map(String.init)
      guard parts.count == 2, let kind = Kind(rawValue: parts[0]), kind == .json || kind == .junit else {
        throw ValidationError("--output-file takes json=<path> or junit=<path>, not \(entry)")
      }
      files[kind] = parts[1]
    }
    let environment = ProcessInfo.processInfo.environment
    // Like vitest: the minimal report when an AI coding agent runs xct.
    var kinds = reporter.isEmpty ? [CodingAgent.isDetected() ? Kind.minimal : .default] : reporter
    let toStandardOutput = kinds.filter { ($0 == .json || $0 == .junit) && files[$0] == nil }
    if toStandardOutput.count > 1 {
      throw ValidationError("json and junit cannot both write to standard output: give one an --output-file")
    }
    // Like vitest: annotations on GitHub Actions, unless a machine report owns standard output.
    if environment["GITHUB_ACTIONS"] == "true", !kinds.contains(.githubActions), toStandardOutput.isEmpty {
      kinds.append(.githubActions)
    }
    func writer(_ kind: Kind) -> (String) -> Void {
      guard let path = files[kind] else { return { text in outputTurn.withLock { _ in print(text) } } }
      return { text in
        do { try (text + "\n").write(toFile: path, atomically: true, encoding: .utf8) } catch {
          FileHandle.standardError.write(Data("xct: cannot write \(path): \(error.localizedDescription)\n".utf8))
        }
      }
    }
    // A machine report owns standard output: the human one goes to standard error.
    let human: (String) -> Void =
      toStandardOutput.isEmpty
      ? { text in outputTurn.withLock { _ in print(text) } }
      : { text in outputTurn.withLock { _ in FileHandle.standardError.write(Data((text + "\n").utf8)) } }
    let reporters: [Reporter] = kinds.map { kind in
      switch kind {
      case .default: TextReporter(style: .detect(), verbose: false, tag: tag, write: human)
      case .verbose: TextReporter(style: .detect(), verbose: true, tag: tag, write: human)
      case .minimal, .agent: TextReporter(style: .detect(), verbose: false, minimal: true, tag: tag, write: human)
      case .json: JSONReporter(write: writer(.json))
      case .junit: JUnitReporter(write: writer(.junit))
      case .githubActions:
        GitHubActionsReporter(
          workspace: environment["GITHUB_WORKSPACE"] ?? FileManager.default.currentDirectoryPath)
      }
    }
    // The tab of a terminal shows the run's state; nothing goes into a pipe or a file.
    let onTerminal = isatty(STDOUT_FILENO) == 1 && toStandardOutput.isEmpty && environment["TERM"] != "dumb"
    let all = reporters + (onTerminal ? [ProgramStatusReporter(id: tag) { sequence in
      outputTurn.withLock { _ in
        print(sequence, terminator: "")
        fflush(stdout)
      }
    }] : [])
    return all.count == 1 ? all[0] : Reporters(all)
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
  @Flag(
    name: [.short, .long],
    help: "Rewrite the snapshots that do not match their reference (swift-snapshot-testing).")
  var update = false
  @Option(help: "Run a failed test again up to this many times; one that passes is flaky. Overrides the run's retry.")
  var retry: Int?
  @Option(
    name: .customLong("repeat"),
    help: "Run each test up to this many times, stopping at its first failure, to find flaky tests.")
  var repeatCount: Int?
  @Flag(help: "Measure line coverage and check the run's coverage.lines.") var coverage = false
  @Flag(help: "Run only the tests that failed in the last runs, on the devices where they failed.") var lastFailed = false
  @Option(
    help: "Run every chosen test this many times over, in order, to catch failures that depend on the tests before; each pass keeps its own log.")
  var iterations: Int?

  func validate() throws {
    if retry != nil, repeatCount != nil { throw ValidationError("--retry and --repeat cannot go together") }
    if let retry, retry < 0 { throw ValidationError("--retry takes 0 or more") }
    if let repeatCount, repeatCount < 2 { throw ValidationError("--repeat takes 2 or more") }
    if let iterations, iterations < 2 { throw ValidationError("--iterations takes 2 or more") }
  }

  func run() throws {
    Interruption.install()
    let plan = try withExitCodes { try selection.plan() }
    let config = plan.config
    var steps = plan.steps
    var options = RunOptions(
      filters: Selection.split(filters), bail: bail, passWithNoTests: passWithNoTests, updateSnapshots: update,
      retry: retry, repeatCount: repeatCount, coverage: coverage)
    if lastFailed {
      let failed = steps.map { step in
        let ids = LastFailed.load(of: LastFailed.file(root: config.directory, run: step.run.name, device: step.device.name))
        return options.filters.isEmpty ? ids : TestEnumeration.select(ids, matching: options.filters)
      }
      steps = steps.indices.filter { !failed[$0].isEmpty }.map { steps[$0] }
      guard !steps.isEmpty else {
        FileHandle.standardError.write(Data("no failed test to run\n".utf8))
        throw ExitCode(0)
      }
      options.filters = Array(Set(failed.joined())).sorted()
      options.passWithNoTests = true
    }
    let reporter = try output.make()
    let lanes = try Lanes(steps: steps, root: config.directory, output: output)
    defer { lanes.shutDownSimulators() }
    var reports: [RunReport] = []
    for iteration in 1...(iterations ?? 1) {
      if iterations != nil { options.iteration = iteration }
      let pass = try lanes.runAll(options: options)
      reports += pass
      if Interruption.isRequested || (bail && pass.contains { $0.outcome != .passed }) { break }
    }
    reporter.finished(reports)
    throw ExitCode(reports.map { $0.outcome.exitCode }.max() ?? 0)
  }
}

struct Watch: ParsableCommand {
  static let configuration = CommandConfiguration(
    abstract: "Run the tests, then again on every file change; keys: a all, f failed, u update snapshots, q quit.")

  @Argument(
    help: "Run only tests whose Target/Suite/test() contains one of these. Arguments after -- go to xcodebuild.")
  var filters: [String] = []
  @OptionGroup var selection: Selection
  @OptionGroup var output: Output

  func run() throws {
    Interruption.install()
    let plan = try withExitCodes { try selection.plan() }
    let (config, steps) = (plan.config, plan.steps)
    let reporter = try output.make()
    let lanes = try Lanes(steps: steps, root: config.directory, output: output)
    defer { lanes.shutDownSimulators() }
    let watcher = try withExitCodes { try FileWatcher(directory: config.directory) }
    let keys = Keys()
    defer { keys.restore() }
    // In Rex, each simulator's screen next to the report while watch runs.
    var simulators: [(name: String, workers: Int)] = []
    for (run, device) in steps {
      guard case .simulator = device.kind else { continue }
      if let index = simulators.firstIndex(where: { $0.name == device.name }) {
        simulators[index].workers = max(simulators[index].workers, run.workers)
      } else {
        simulators.append((device.name, run.workers))
      }
    }
    var panes: [String] = []
    if let anchor = ProcessInfo.processInfo.environment["REX_BLOCK"], isatty(STDOUT_FILENO) == 1, !simulators.isEmpty,
      let executable = Bundle.main.executablePath
    {
      do {
        panes = try RexPanes.openSimulators(
          simulators, executable: executable, directory: FileManager.default.currentDirectoryPath, anchor: anchor)
      } catch {
        reporter.warn("cannot open the simulator panes in Rex: \(error)")
      }
    }
    defer { RexPanes.close(panes) }
    let style = Style.detect()
    let all = RunOptions(filters: Selection.split(filters))
    var options = all
    func say(_ text: String) { FileHandle.standardError.write(Data("\(text)\n".utf8)) }
    while true {
      let reports = try lanes.runAll(options: options)
      reporter.finished(reports)
      // A file change after `u` runs the plain way again.
      options.updateSnapshots = false
      if Interruption.isRequested { throw ExitCode(130) }
      let failed = reports.flatMap { $0.tests.filter { $0.status == .failed }.map(\.id) }
      say(
        "\n" + style.dim("waiting for file changes; press ")
          + [("a", "all"), ("f", "failed"), ("u", "update snapshots"), ("q", "quit")]
          .map { "\(style.bold($0.0)) \(style.dim($0.1))" }.joined(separator: style.dim(", ")))
      keys.discard()
      var next: RunOptions?
      while next == nil {
        if Interruption.isRequested { throw ExitCode(130) }
        if watcher.consumeChange() { next = options }
        switch keys.read() {
        case "a": next = all
        case "f":
          if failed.isEmpty { say(style.dim("no failed test to run")) } else {
            next = RunOptions(filters: failed, passWithNoTests: true)
          }
        case "u":
          next = options
          next?.updateSnapshots = true
        case "q": throw ExitCode(0)
        default: break
        }
        if next == nil { usleep(100_000) }
      }
      options = next!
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

struct Sim: ParsableCommand {
  static let configuration = CommandConfiguration(
    abstract: "Show a simulator device's screen in this terminal, a few times a second, until Ctrl-C.",
    discussion: "Needs a terminal that draws Kitty graphics: Rex, Ghostty, Kitty. Waits while the simulator is not booted.")

  @Argument(help: "A simulator device of the configuration.") var device: String
  @Option(help: "Which of the simulators a run with workers tests on, from 1 in copy order.") var worker = 1

  func run() throws {
    Interruption.install()
    let current = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    let config = try withExitCodes {
      guard let file = XctConfig.find(from: current) else {
        throw XctError.configuration("no \(XctConfig.fileName) in \(current.path) or above")
      }
      return try XctConfig.load(file)
    }
    guard let chosen = config.devices[device], case .simulator(let model, let os, let simulator, _) = chosen.kind else {
      throw ValidationError("\(device) is not a simulator device of \(XctConfig.fileName)")
    }
    let file = FileManager.default.temporaryDirectory.appending(path: "xct-sim-\(ProcessInfo.processInfo.processIdentifier).png")
    defer { try? FileManager.default.removeItem(at: file) }
    func draw(_ text: String) {
      print(text, terminator: "")
      fflush(stdout)
    }
    draw("\u{1B}[?25l\u{1B}[2J")
    defer { draw("\u{1B}_Ga=d,q=2\u{1B}\\\u{1B}[2J\u{1B}[H\u{1B}[?25h") }
    var size = winsize()
    // What the last frame was drawn for: an image of another size stays behind the new one.
    var shown: [Int] = []
    let waiting = worker == 1 ? "\(simulator ?? model) to boot" : "worker \(worker) to start"
    while !Interruption.isRequested {
      guard let booted = try? SimulatorScreen.booted(model: model, platform: chosen.platform, os: os, simulator: simulator, worker: worker)
      else {
        shown = []
        draw("\u{1B}_Ga=d,q=2\u{1B}\\\u{1B}[H\u{1B}[2K\(device): waiting for \(waiting)")
        sleep(1)
        continue
      }
      guard let png = try? SimulatorScreen.screenshot(udid: booted.udid, to: file) else {
        // A screenshot that did not come in time keeps the last frame.
        draw("\u{1B}[H\u{1B}[2K\(device) · \(booted.name) does not give its screen yet")
        usleep(500_000)
        continue
      }
      _ = ioctl(STDOUT_FILENO, TIOCGWINSZ, &size)
      let geometry = [Int(size.ws_col), Int(size.ws_row), Int(size.ws_xpixel), Int(size.ws_ypixel)]
      if geometry != shown {
        draw("\u{1B}_Ga=d,q=2\u{1B}\\\u{1B}[2J")
        shown = geometry
      }
      let columns = max(Int(size.ws_col), 1)
      let rows = max(Int(size.ws_row), 2)
      draw(
        SimulatorScreen.frame(
          png: png, header: "\(device) · \(booted.name)", columns: columns, rows: rows - 1,
          cell: (Int(size.ws_xpixel) / columns, Int(size.ws_ypixel) / rows)))
      usleep(200_000)
    }
  }
}

struct Init: ParsableCommand {
  static let configuration = CommandConfiguration(
    abstract: "Ask which projects, schemes and devices to test, write xct.config.json, then check it as doctor does.")

  func run() throws {
    let directory = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    let file = directory.appending(path: XctConfig.fileName)
    if FileManager.default.fileExists(atPath: file.path) {
      throw ValidationError("\(file.path) exists: edit it, or delete it to start over")
    }
    let wizard = Wizard(directory: directory, say: { print($0) }) { prompt in
      print(prompt, terminator: "")
      fflush(stdout)
      return readLine()
    }
    let text = try withExitCodes { try wizard.run() }
    try text.write(to: file, atomically: true, encoding: .utf8)
    print("\nwrote \(XctConfig.fileName); simulator settings, workers, retry and coverage: see the schema\n")
    try Doctor().run()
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

/// Every line of output whole: devices test at once.
private let outputTurn = Mutex(())

/// One lane per device: lanes test at once, each runs its device's steps in the order of the configuration, like
/// vitest's files in workers. A lane keeps its runner, and so its simulator, across the cycles of watch. Unchecked:
/// a lane's runner and reporter are used by the lane's own thread only, and what lanes share is behind Mutex and Atomic.
private final class Lanes: @unchecked Sendable {
  let steps: [(run: TestRun, device: Device)]
  let lanes: [(runner: Runner, reporter: Reporter, steps: [Int])]

  init(steps: [(run: TestRun, device: Device)], root: URL, output: Output) throws {
    self.steps = steps
    let groups = Dictionary(grouping: steps.indices) { steps[$0].device.name }.values.sorted { $0[0] < $1[0] }
    lanes = try groups.map { indices in
      let reporter = try output.make(tag: groups.count > 1 ? steps[indices[0]].device.name : nil)
      let runner = Runner(root: root, reporter: reporter, passthroughArguments: Selection.xcodebuildArgs)
      return (runner, reporter, indices)
    }
  }

  func shutDownSimulators() { lanes.forEach { $0.runner.shutDownSimulators() } }

  /// The reports in the order of the steps. An interruption, or a failure with `--bail`, lets no lane start another
  /// step; the steps already testing finish.
  func runAll(options: RunOptions) throws -> [RunReport] {
    let reports = Mutex<[Int: RunReport]>([:])
    let failure = Mutex<(any Error)?>(nil)
    let stop = Atomic<Bool>(false)
    DispatchQueue.concurrentPerform(iterations: lanes.count) { index in
      let lane = lanes[index]
      for step in lane.steps where !stop.load(ordering: .relaxed) {
        do {
          let report = try withExitCodes { try lane.runner.run(steps[step].run, on: steps[step].device, options: options) }
          lane.reporter.runFinished(report)
          reports.withLock { $0[step] = report }
          if report.outcome == .interrupted || (options.bail && report.outcome != .passed) {
            stop.store(true, ordering: .relaxed)
          }
        } catch {
          failure.withLock { $0 = $0 ?? error }
          stop.store(true, ordering: .relaxed)
        }
      }
    }
    if let error = failure.withLock({ $0 }) { throw error }
    return reports.withLock { $0.sorted { $0.key < $1.key }.map(\.value) }
  }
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
