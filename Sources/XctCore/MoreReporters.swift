import Foundation

/// Several reporters at once, e.g. the default one and GitHub Actions annotations.
public final class Reporters: Reporter {
  let all: [Reporter]

  public init(_ all: [Reporter]) { self.all = all }

  public func runStarted(name: String?, scheme: String, destination: String, slowTestThreshold: Double) {
    all.forEach { $0.runStarted(name: name, scheme: scheme, destination: destination, slowTestThreshold: slowTestThreshold) }
  }
  public func building() { all.forEach { $0.building() } }
  public func testFinished(_ test: TestResult) { all.forEach { $0.testFinished(test) } }
  public func suiteFinished(target: String, suite: String) { all.forEach { $0.suiteFinished(target: target, suite: suite) } }
  public func runFinished(_ report: RunReport) { all.forEach { $0.runFinished(report) } }
  public func finished(_ reports: [RunReport]) { all.forEach { $0.finished(reports) } }
  /// Once, not once per reporter.
  public func warn(_ message: String) { all.first?.warn(message) }
}

/// GitHub Actions annotations: each failure as an `::error` workflow command, shown on its line of the pull request
/// (https://docs.github.com/actions/reference/workflow-commands-for-github-actions).
public final class GitHubActionsReporter: Reporter {
  let workspace: String
  private let write: (String) -> Void

  public init(workspace: String, write: @escaping (String) -> Void = { print($0) }) {
    self.workspace = workspace
    self.write = write
  }

  public func runFinished(_ report: RunReport) {
    for test in report.tests where test.status == .failed {
      for issue in test.issues.isEmpty ? [Issue(message: "failed")] : test.issues {
        write(Self.command(issue, title: test.id, workspace: workspace))
      }
    }
    for error in report.errors { write(Self.command(error, title: report.name, workspace: workspace)) }
  }

  static func command(_ issue: Issue, title: String, workspace: String) -> String {
    let file = issue.file.map { $0.hasPrefix(workspace + "/") ? String($0.dropFirst(workspace.count + 1)) : $0 }
    let properties = [
      file.map { "file=\(escapeProperty($0))" }, issue.line.map { "line=\($0)" }, issue.column.map { "col=\($0)" },
      "title=\(escapeProperty(title))",
    ].compactMap { $0 }
    let message = issue.message + (issue.hint.map { "\n\nhint: \($0)" } ?? "")
    return "::error \(properties.joined(separator: ","))::\(escapeData(message))"
  }

  static func escapeData(_ text: String) -> String {
    text.replacing("%", with: "%25").replacing("\r", with: "%0D").replacing("\n", with: "%0A")
  }

  static func escapeProperty(_ text: String) -> String {
    escapeData(text).replacing(":", with: "%3A").replacing(",", with: "%2C")
  }
}

/// A JUnit XML report of every run when all are done, for CI systems that read JUnit.
public final class JUnitReporter: Reporter {
  private let write: (String) -> Void

  public init(write: @escaping (String) -> Void = { print($0) }) { self.write = write }

  public func finished(_ reports: [RunReport]) {
    func count(_ status: TestStatus) -> Int { reports.reduce(0) { $0 + $1.count(status) } }
    let errors = reports.reduce(0) { $0 + $1.errors.count }
    let time = reports.reduce(0) { $0 + $1.testDuration }
    var xml = #"<?xml version="1.0" encoding="UTF-8"?>"# + "\n"
    xml += #"<testsuites name="xct" tests="\#(reports.reduce(0) { $0 + $1.tests.count })" failures="\#(count(.failed))" errors="\#(errors)" skipped="\#(count(.skipped))" time="\#(seconds(time))">"# + "\n"
    for report in reports {
      xml += #"  <testsuite name="\#(escape(report.name))" tests="\#(report.tests.count)" failures="\#(report.count(.failed))" errors="\#(report.errors.count)" skipped="\#(report.count(.skipped))" time="\#(seconds(report.testDuration))">"# + "\n"
      for test in report.tests {
        let suite = ([test.target] + (test.suite.isEmpty ? [] : [test.suite])).joined(separator: ".")
        xml += #"    <testcase classname="\#(escape(suite))" name="\#(escape(test.name))" time="\#(seconds(test.duration))""#
        switch test.status {
        case .passed: xml += "/>\n"
        case .skipped: xml += ">\n      <skipped/>\n    </testcase>\n"
        case .failed:
          xml += ">\n"
          for issue in test.issues.isEmpty ? [Issue(message: "failed")] : test.issues {
            xml += #"      <failure message="\#(escape(firstLine(issue.message)))">\#(escape(detail(issue)))</failure>"# + "\n"
          }
          xml += "    </testcase>\n"
        }
      }
      for error in report.errors {
        xml += #"    <testcase classname="\#(escape(report.name))" name="\#(escape(report.scheme))" time="0">"# + "\n"
        xml += #"      <error message="\#(escape(firstLine(error.message)))">\#(escape(detail(error)))</error>"# + "\n"
        xml += "    </testcase>\n"
      }
      xml += "  </testsuite>\n"
    }
    xml += "</testsuites>"
    write(xml)
  }

  private func seconds(_ value: Double) -> String { String(format: "%.3f", value) }
  private func firstLine(_ text: String) -> String { String(text.prefix { $0 != "\n" }) }

  private func detail(_ issue: Issue) -> String {
    var text = issue.message
    if let file = issue.file { text += "\n" + [file, issue.line.map(String.init)].compactMap { $0 }.joined(separator: ":") }
    if let hint = issue.hint { text += "\nhint: \(hint)" }
    return text
  }

  private func escape(_ text: String) -> String {
    text.replacing("&", with: "&amp;").replacing("<", with: "&lt;").replacing(">", with: "&gt;")
      .replacing("\"", with: "&quot;")
  }
}

/// The run's state on the terminal's tab, in Rex's Program Status Protocol (OSC 7501,
/// https://www.superlogical.com/rex/docs/build/program-status.md): working with the counts so far, then done or
/// error. With several devices each device has its own record, `id` its name; the end of everything sets the root.
/// Terminals that do not know the sequence ignore it.
public final class ProgramStatusReporter: Reporter {
  let id: String?
  private let write: (String) -> Void
  private var run = ""
  private var statuses: [String: TestStatus] = [:]

  public init(id: String?, write: @escaping (String) -> Void) {
    self.id = id
    self.write = write
  }

  public func runStarted(name: String?, scheme: String, destination: String, slowTestThreshold: Double) {
    run = name ?? scheme
    statuses = [:]
    report("working", "\(run): starting")
  }

  public func building() { report("working", "\(run): building") }

  public func testFinished(_ test: TestResult) {
    // A retried test finishes once per attempt: the last attempt stands.
    statuses[test.id] = test.status
    report("working", "\(run): " + Self.counts(failed: statuses.values.count { $0 == .failed }, passed: statuses.values.count { $0 == .passed }))
  }

  public func runFinished(_ report: RunReport) {
    self.report(report.outcome == .passed ? "done" : "error", "\(run): \(Self.summary(of: [report]))")
  }

  public func finished(_ reports: [RunReport]) {
    guard id == nil else { return }
    report(reports.allSatisfy { $0.outcome == .passed } ? "done" : "error", Self.summary(of: reports))
  }

  static func summary(of reports: [RunReport]) -> String {
    if reports.contains(where: { $0.outcome == .buildFailed }) { return "build failed" }
    return counts(
      failed: reports.reduce(0) { $0 + $1.count(.failed) }, passed: reports.reduce(0) { $0 + $1.count(.passed) })
  }

  static func counts(failed: Int, passed: Int) -> String {
    (failed > 0 ? "\(failed) failed, " : "") + "\(passed) passed"
  }

  private func report(_ state: String, _ message: String) {
    let pairs = ["state=\(state)", "app=xct"] + (id.map { ["id=\($0)"] } ?? []) + ["msg=\(Data(message.utf8).base64EncodedString())"]
    write("\u{1B}]7501;\(pairs.joined(separator: ":"))\u{1B}\\")
  }
}
