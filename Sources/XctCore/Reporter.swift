import Foundation

public protocol Reporter: AnyObject {
  /// `slowTestThreshold`: seconds after which a passing test shows as slow.
  func runStarted(name: String?, scheme: String, destination: String, slowTestThreshold: Double)
  func building()
  func testFinished(_ test: TestResult)
  func suiteFinished(target: String, suite: String)
  func runFinished(_ report: RunReport)
  func finished(_ reports: [RunReport])
  /// Something the user should know that is not a result, on standard error.
  func warn(_ message: String)
}

/// Reporters that report only at the end leave the live events alone.
extension Reporter {
  public func runStarted(name: String?, scheme: String, destination: String, slowTestThreshold: Double) {}
  public func building() {}
  public func testFinished(_ test: TestResult) {}
  public func suiteFinished(target: String, suite: String) {}
  public func runFinished(_ report: RunReport) {}
  public func finished(_ reports: [RunReport]) {}
  public func warn(_ message: String) { FileHandle.standardError.write(Data("xct: \(message)\n".utf8)) }
}

/// Colors only on a terminal; `NO_COLOR` turns them off and `FORCE_COLOR` on (https://no-color.org).
public struct Style: Sendable {
  public let colors: Bool

  public init(colors: Bool) { self.colors = colors }

  public static func detect(environment: [String: String] = ProcessInfo.processInfo.environment) -> Style {
    if let force = environment["FORCE_COLOR"], force != "0" { return Style(colors: true) }
    if environment["NO_COLOR"].map({ !$0.isEmpty }) == true || environment["TERM"] == "dumb" {
      return Style(colors: false)
    }
    return Style(colors: isatty(STDOUT_FILENO) == 1)
  }

  public func paint(_ text: String, _ code: String) -> String { colors ? "\u{1B}[\(code)m\(text)\u{1B}[0m" : text }
  public func green(_ text: String) -> String { paint(text, "32") }
  public func red(_ text: String) -> String { paint(text, "31") }
  public func yellow(_ text: String) -> String { paint(text, "33") }
  public func dim(_ text: String) -> String { paint(text, "2") }
  public func bold(_ text: String) -> String { paint(text, "1") }
  func badge(_ text: String, _ code: String) -> String { colors ? paint(" \(text) ", "\(code);1") : text }
}

public func formatDuration(_ seconds: Double) -> String {
  if seconds < 1 { return "\(Int((seconds * 1000).rounded()))ms" }
  if seconds < 60 { return String(format: "%.2fs", seconds) }
  let total = Int(seconds.rounded())
  return "\(total / 60)m \(total % 60)s"
}

/// The human report, like vitest's: one line per suite (per test with `verbose`), the failures with their messages and
/// source lines after the run, then the counts. `minimal`, for agents, like vitest's: no live lines and no duration,
/// only what failed, the counts and how to run the failures again.
public final class TextReporter: Reporter {
  let style: Style
  let verbose: Bool
  let minimal: Bool
  let directory: String
  private let write: (String) -> Void
  private var pending: [String: [TestResult]] = [:]
  private var order: [String] = []
  private var slowTestThreshold = Double.infinity
  /// The device, before each live line, when several devices test at once.
  let tag: String?
  /// The run testing now, repeated over its report when several devices test at once.
  private var header = ""
  /// xcodebuild says a suite finished only when the whole run ends, so a long run would show nothing until then: a
  /// line with the counts so far comes when nothing was shown for `progressInterval` seconds.
  private let progressInterval: TimeInterval
  private let now: () -> Date
  private var shownAt: Date
  /// The last outcome of each test that finished: a retried test finishes once per attempt.
  private var finished: [String: TestStatus] = [:]

  public init(
    style: Style, verbose: Bool, minimal: Bool = false, directory: String = FileManager.default.currentDirectoryPath,
    tag: String? = nil, write: @escaping (String) -> Void = { print($0) }, progressInterval: TimeInterval = 15,
    now: @escaping () -> Date = Date.init
  ) {
    self.progressInterval = progressInterval
    self.now = now
    self.shownAt = now()
    self.tag = tag
    self.style = style
    self.verbose = verbose
    self.minimal = minimal
    self.directory = directory
    self.write = write
  }

  public func runStarted(name: String?, scheme: String, destination: String, slowTestThreshold: Double) {
    self.slowTestThreshold = slowTestThreshold
    let title = [name, scheme].compactMap { $0 }.reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
    header = "\(title.joined(separator: " · ")) \(style.dim("· \(destination)"))"
    if minimal { return }
    write("\n\(style.badge("RUN", "44")) \(header)")
  }

  public func building() {
    if minimal { return }
    write(style.dim(" \(prefix)building for testing…"))
    (shownAt, finished) = (now(), [:])
  }

  private var prefix: String { tag.map { "\(style.bold($0)) " } ?? "" }

  public func testFinished(_ test: TestResult) {
    if minimal { return }
    if verbose {
      write(" \(mark(test.status)) \(prefix)\(test.id) \(duration(of: test))")
      return
    }
    finished[test.id] = test.status
    if now().timeIntervalSince(shownAt) >= progressInterval {
      let failed = finished.values.count { $0 == .failed }
      write(style.dim(" \(prefix)\(finished.count) test\(finished.count == 1 ? "" : "s") done, \(failed) failed"))
      shownAt = now()
    }
    let key = test.target + "/" + test.suite
    if pending[key] == nil { order.append(key) }
    // A retried or repeated test finishes once per attempt: the last attempt stands.
    pending[key, default: []].removeAll { $0.id == test.id }
    pending[key, default: []].append(test)
  }

  public func suiteFinished(target: String, suite: String) {
    if !verbose { flush(target + "/" + suite) }
  }

  /// Alone, a run's whole report. With other devices testing at once, one line: the report of all of them comes once
  /// at the end, in `finished`.
  public func runFinished(_ report: RunReport) {
    order.forEach(flush)
    order = []
    if tag != nil {
      write(" \(mark(report)) \(report.name) \(style.dim("·")) \(summary(of: report))")
      return
    }
    var lines = details(of: report, label: nil)
    if report.outcome != .buildFailed {
      if minimal, report.tests.contains(where: { $0.status == .failed }) { lines.append(style.dim(" rerun: xct --last-failed")) }
      lines += totals(of: [report])
    }
    write(lines.joined(separator: "\n"))
  }

  /// Several devices: what failed in every run, a line per run, then the counts of all runs. With `--iterations`:
  /// which tests failed in which passes, then the passes that failed.
  public func finished(_ reports: [RunReport]) {
    if Set(reports.map(\.destination)).count > 1 {
      var lines: [String] = []
      let failed = reports.reduce(0) { $0 + $1.tests.count { $0.status == .failed } }
      if failed > 0 || reports.contains(where: { !$0.errors.isEmpty && $0.outcome != .buildFailed }) {
        lines.append("\n" + style.red("⎯⎯⎯ Failed Tests \(failed) ⎯⎯⎯"))
      }
      for report in reports { lines += details(of: report, label: report.name) }
      if minimal, failed > 0 { lines.append(style.dim(" rerun: xct --last-failed")) }
      lines.append("")
      for report in reports { lines.append(" \(mark(report)) \(report.name) \(style.dim("·")) \(summary(of: report))") }
      lines += totals(of: reports)
      write(lines.joined(separator: "\n"))
    }
    iterationsSummary(reports)
  }

  private func mark(_ report: RunReport) -> String {
    switch report.outcome {
    case .passed: mark(.passed)
    case .noTests, .interrupted: mark(.skipped)
    default: mark(.failed)
    }
  }

  /// A run in one line: its counts and how long it took.
  private func summary(of report: RunReport) -> String {
    if report.outcome == .buildFailed { return style.red("build failed") }
    let time = minimal ? "" : " " + style.dim(formatDuration(report.buildDuration + report.testDuration))
    return counts(of: [report]) + time
  }

  private func counts(of reports: [RunReport]) -> String {
    let tests = reports.flatMap(\.tests)
    let failed = tests.count { $0.status == .failed }
    let flaky = tests.count { $0.failedAttempts > 0 }
    let skipped = tests.count { $0.status == .skipped }
    var counts: [String] = []
    if failed > 0 { counts.append(style.red("\(failed) failed")) }
    counts.append(style.green("\(tests.count { $0.status == .passed }) passed"))
    if flaky > 0 { counts.append(style.yellow("\(flaky) flaky")) }
    if skipped > 0 { counts.append(style.yellow("\(skipped) skipped")) }
    return counts.joined(separator: style.dim(" | ")) + " " + style.dim("(\(tests.count))")
  }

  /// The Tests, Snapshots and Duration lines. Devices test at once and a device's runs one after another: the runs
  /// take as long as the device that took longest.
  private func totals(of reports: [RunReport]) -> [String] {
    var lines = [""]
    if reports.count == 1, reports[0].outcome == .noTests { lines.append(style.yellow(" No test found")) }
    if reports.contains(where: { $0.outcome == .interrupted }) { lines.append(style.yellow(" Interrupted")) }
    lines.append(" \(style.dim("Tests"))     \(counts(of: reports))")
    let entries = reports.flatMap(\.snapshots.entries)
    if !entries.isEmpty {
      let snapshots = [
        (Snapshots.Change.written, style.green), (.updated, style.green), (.failed, style.red),
      ].compactMap { change, paint in
        let count = entries.count { $0.change == change }
        return count > 0 ? paint("\(count) \(change.rawValue)") : nil
      }
      lines.append(" \(style.dim("Snapshots")) \(snapshots.joined(separator: style.dim(" | ")))")
    }
    if minimal { return lines }
    if reports.count == 1 {
      let report = reports[0]
      lines.append(
        " \(style.dim("Duration"))  \(formatDuration(report.buildDuration + report.testDuration)) "
          + style.dim("(build \(formatDuration(report.buildDuration)), tests \(formatDuration(report.testDuration)))"))
    } else {
      let byDevice = Dictionary(grouping: reports, by: \.destination).values
      let longest = byDevice.map { $0.reduce(0) { $0 + $1.buildDuration + $1.testDuration } }.max() ?? 0
      lines.append(" \(style.dim("Duration"))  \(formatDuration(longest))")
    }
    return lines
  }

  /// What a run leaves to read: a failed build, the failed tests and errors, written snapshots, flaky tests and
  /// coverage. `label` names the run when several are reported together.
  private func details(of report: RunReport, label: String?) -> [String] {
    var lines: [String] = []
    let write = { lines.append($0) }
    let name = label.map { " " + style.dim($0) } ?? ""
    if report.outcome == .buildFailed {
      write("\n\(style.badge("BUILD FAILED", "41")) \(report.scheme)\(name)")
      report.errors.forEach { write(" \(style.red("×")) \(describe($0))") }
      write(style.dim(" log: \(report.logPath)"))
      return lines
    }
    let failed = report.tests.filter { $0.status == .failed }
    if !failed.isEmpty || !report.errors.isEmpty {
      if label == nil { write("\n" + style.red("⎯⎯⎯ Failed Tests \(failed.count) ⎯⎯⎯")) }
      for test in failed {
        write("\n\(style.badge("FAIL", "41")) \(test.id)\(name)")
        test.issues.forEach { write(describe($0)) }
        test.attachments.forEach { write(style.dim("  attachment: \($0)")) }
      }
      for error in report.errors { write("\n\(style.badge("ERROR", "41"))\(name) \(describe(error))") }
      write(style.dim("\n log: \(report.logPath)"))
    }
    let recorded = report.snapshots.entries.filter { $0.change != .failed }
    if !recorded.isEmpty {
      write("")
      for entry in recorded {
        let file = entry.file.map { $0.hasPrefix(directory + "/") ? String($0.dropFirst(directory.count + 1)) : $0 }
        write(" \(style.green(entry.change == .written ? "+" : "~")) \(entry.test)\(name)" + (file.map { style.dim(" ❯ \($0)") } ?? ""))
      }
    }
    let flaky = report.tests.filter { $0.failedAttempts > 0 }
    if !flaky.isEmpty {
      write("")
      for test in flaky {
        let attempts = "\(test.failedAttempts) failed attempt\(test.failedAttempts == 1 ? "" : "s")"
        write(" \(style.yellow("↻")) \(test.id)\(name) \(style.dim("passed after \(attempts)"))")
        test.issues.first.map { write(style.dim("   \($0.message.prefix { $0 != "\n" })")) }
      }
    }
    if let coverage = report.coverage {
      write("")
      write(" \(style.dim("% Lines"))\(name)")
      for target in coverage.targets {
        let percent = target.executableLines == 0 ? 100 : Double(target.coveredLines) * 100 / Double(target.executableLines)
        write(" \(String(format: "%6.2f%%", percent))  \(target.name) \(style.dim("(\(target.coveredLines)/\(target.executableLines))"))")
      }
      let total = String(format: "%6.2f%%", coverage.percent)
      write(
        " \(coverage.meetsThreshold ? style.green(total) : style.red(total))  all \(style.dim("(\(coverage.coveredLines)/\(coverage.executableLines))"))"
          + (coverage.threshold.map { style.dim(", needs \(String(format: "%g", $0))%") } ?? ""))
    }
    return lines
  }

  private func iterationsSummary(_ reports: [RunReport]) {
    let passes = Dictionary(grouping: reports.filter { $0.iteration != nil }) { $0.iteration! }
    guard !passes.isEmpty else { return }
    var failures: [String: [Int]] = [:]
    var order: [String] = []
    for report in reports {
      for test in report.tests where test.status == .failed {
        // A crashed runner is a test named with its process: one line for every pass it crashed in.
        let key = "\(report.name) \(test.id.replacing(/-Runner \(\d+\)/, with: "-Runner"))"
        if failures[key] == nil { order.append(key) }
        failures[key, default: []].append(report.iteration!)
      }
    }
    var lines = ["\n" + style.badge("ITERATIONS", "44")]
    for key in order {
      let iterations = failures[key]!
      lines.append(" \(style.red("×")) \(key) \(style.dim("failed in \(iterations.count) of \(passes.count): \(iterations.map(String.init).joined(separator: ", "))"))")
    }
    let failed = passes.values.count { $0.contains { $0.outcome != .passed } }
    let counts = (failed > 0 ? [style.red("\(failed) failed")] : []) + [style.green("\(passes.count - failed) passed")]
    lines.append("")
    lines.append(" \(style.dim("Iterations")) \(counts.joined(separator: style.dim(" | "))) \(style.dim("(\(passes.count))"))")
    write(lines.joined(separator: "\n"))
  }

  public func warn(_ message: String) { FileHandle.standardError.write(Data("xct: \(message)\n".utf8)) }

  private func flush(_ key: String) {
    guard let tests = pending.removeValue(forKey: key) else { return }
    order.removeAll { $0 == key }
    var lines: [String] = []
    let write = { lines.append($0) }
    defer {
      self.write(lines.joined(separator: "\n"))
      shownAt = now()
    }
    let failed = tests.filter { $0.status == .failed }
    let total = formatDuration(tests.reduce(0) { $0 + $1.duration })
    let summary = "\(tests.count) test\(tests.count == 1 ? "" : "s")" + (failed.isEmpty ? "" : style.red(" | \(failed.count) failed"))
    let status: TestStatus =
      !failed.isEmpty ? .failed : tests.allSatisfy { $0.status == .skipped } ? .skipped : .passed
    write(" \(mark(status)) \(prefix)\(key) \(style.dim("("))\(summary)\(style.dim(")")) \(style.dim(total))")
    // Like vitest: the failed tests and the slow ones get a line of their own under the suite.
    for test in tests where test.status == .failed || isSlow(test) {
      write("   \(mark(test.status)) \(test.name) \(duration(of: test))")
    }
  }

  private func isSlow(_ test: TestResult) -> Bool { test.status == .passed && test.duration > slowTestThreshold }

  private func duration(of test: TestResult) -> String {
    isSlow(test) ? style.yellow(formatDuration(test.duration)) : style.dim(formatDuration(test.duration))
  }

  private func mark(_ status: TestStatus) -> String {
    switch status {
    case .passed: style.green("✓")
    case .failed: style.red("×")
    case .skipped: style.yellow("↓")
    }
  }

  private func describe(_ issue: Issue) -> String {
    var text = style.red(issue.message)
    if let file = issue.file {
      let path = file.hasPrefix(directory + "/") ? String(file.dropFirst(directory.count + 1)) : file
      let place = [path, issue.line.map(String.init), issue.column.map(String.init)].compactMap { $0 }
      text += "\n" + style.dim("  ❯ ") + place.joined(separator: ":")
    }
    if let hint = issue.hint { text += "\n" + style.yellow("  hint: ") + hint }
    return text
  }
}

/// One JSON document when every run is done, nothing before it.
public final class JSONReporter: Reporter {
  private let write: (String) -> Void

  public init(write: @escaping (String) -> Void = { print($0) }) { self.write = write }

  public func finished(_ reports: [RunReport]) {
    struct Document: Encodable {
      let success: Bool
      let runs: [RunReport]
    }
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
    let document = Document(success: reports.allSatisfy { $0.outcome == .passed }, runs: reports)
    write(String(decoding: (try? encoder.encode(document)) ?? Data(), as: UTF8.self))
  }
}
