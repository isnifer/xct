import Foundation

/// Reads a result bundle through `xcresulttool get test-results` and `get build-results`, the interface Apple documents
/// and versions (`--schema`). Every field xct reads exists in every schema version except the source location of a
/// failure, which came with 0.3.0; xct asks for 0.3.0, or for the tool's own version when the tool is older.
public enum ResultBundle {
  static let wantedSchemaVersion = "0.3.0"

  /// The schema version xct reads: the wanted one, or the version this xcresulttool answers in by default when that
  /// one is older (Xcode 26.6 refuses 0.3.0).
  public static func schemaVersion() throws -> String {
    // The help wraps its lines anywhere, the version too: read it as one line of words.
    let words = String(decoding: try Shell.capture(["xcresulttool", "help", "get", "test-results", "tests"]), as: UTF8.self)
      .split(whereSeparator: \.isWhitespace)
    guard let index = words.firstIndex(of: "version:"), index > 1, words[index - 1] == "schema",
      words[index - 2] == "Default", index + 1 < words.count
    else { throw XctError.unexpectedOutput("xcresulttool help without a default schema version") }
    let version = words[index + 1].trimmingCharacters(in: CharacterSet(charactersIn: "."))
    return version.compare(wantedSchemaVersion, options: .numeric) == .orderedAscending ? version : wantedSchemaVersion
  }

  /// True when the schema has the source location of a failure.
  public static func hasSourceLocations(_ version: String) -> Bool {
    version.compare(wantedSchemaVersion, options: .numeric) != .orderedAscending
  }

  public static func tests(at bundle: URL) throws -> [TestResult] {
    let data = try Shell.capture([
      "xcresulttool", "get", "test-results", "tests", "--path", bundle.path, "--schema-version", schemaVersion(),
    ])
    return try parseTests(data)
  }

  /// The attachments Xcode kept for the failed tests (screenshots, screen recordings, element descriptions; by default
  /// it keeps none for a test that passed), exported into `directory`: their files by `Target/Suite/test()`.
  public static func exportAttachments(of tests: [TestResult], bundle: URL, into directory: URL) throws -> [String: [String]] {
    _ = try Shell.capture([
      "xcresulttool", "export", "attachments", "--path", bundle.path, "--output-path", directory.path,
    ])
    return try parseAttachments(
      Data(contentsOf: directory.appending(path: "manifest.json")), of: tests, directory: directory)
  }

  /// A manifest entry names its test as `Suite/test()`, and its target in a URL,
  /// `test://com.apple.xcode/<project>/<Target>/…`; a runner that crashed is named without a URL, with its crash log.
  /// Files without an extension (UI snapshots) open only in Xcode, so they are left out.
  static func parseAttachments(_ data: Data, of tests: [TestResult], directory: URL) throws -> [String: [String]] {
    struct Entry: Decodable {
      struct Attachment: Decodable { let exportedFileName: String }
      let testIdentifier: String?
      let testIdentifierURL: String?
      let attachments: [Attachment]
    }
    var files: [String: [String]] = [:]
    for entry in try JSONDecoder().decode([Entry].self, from: data) {
      guard
        let identifier = entry.testIdentifier,
        let test = tests.first(where: { test in
          test.id == "\(test.target)/\(identifier)"
            && entry.testIdentifierURL.map { $0.contains("/\(test.target)/") } != false
        })
      else { continue }
      files[test.id, default: []] += entry.attachments.map(\.exportedFileName).filter { $0.contains(".") }
        .map { directory.appending(path: $0).path }
    }
    return files
  }

  public static func buildErrors(at bundle: URL) throws -> [Issue] {
    try parseBuildErrors(Shell.capture(["xcresulttool", "get", "build-results", "--path", bundle.path]))
  }

  public static func parseTests(_ data: Data) throws -> [TestResult] {
    var results: [TestResult] = []
    func walk(_ node: TestNode, target: String?) throws {
      switch node.nodeType {
      case "Unit test bundle", "UI test bundle":
        try node.children?.forEach { try walk($0, target: node.name) }
      case "Test Case":
        guard let target else { throw XctError.unexpectedOutput("a test case outside a test bundle: \(node.name)") }
        let identifier = node.nodeIdentifier ?? node.name
        var path = identifier.split(separator: "/").map(String.init)
        let name = path.popLast() ?? node.name
        let status: TestStatus =
          switch node.result {
          case "Passed", "Expected Failure": .passed
          case "Skipped": .skipped
          default: .failed
          }
        // Retries and repeats run a test again under "Repetition" nodes; a passed test with a failed one is flaky.
        let failedAttempts =
          status == .passed
          ? (node.children ?? []).count { $0.nodeType == "Repetition" && $0.result == "Failed" } : 0
        results.append(
          TestResult(
            id: "\(target)/\(identifier)", target: target, suite: path.joined(separator: "/"), name: name,
            status: status, duration: node.durationInSeconds ?? 0,
            issues: status == .failed || failedAttempts > 0 ? failures(in: node) : [], failedAttempts: failedAttempts))
      default:
        try node.children?.forEach { try walk($0, target: target) }
      }
    }
    for node in try JSONDecoder().decode(Tests.self, from: data).testNodes { try walk(node, target: nil) }
    return results
  }

  public static func parseBuildErrors(_ data: Data) throws -> [Issue] {
    try JSONDecoder().decode(BuildResults.self, from: data).errors.map { error in
      let location = error.sourceURL.map(DocumentLocation.init(url:))
      return Issue(message: error.message, file: location?.file, line: location?.line, column: location?.column)
    }
  }

  /// Every failure message under a test case: parameterized tests and repetitions nest them one level deeper.
  private static func failures(in node: TestNode) -> [Issue] {
    (node.children ?? []).flatMap { child -> [Issue] in
      guard child.nodeType == "Failure Message" else { return failures(in: child) }
      return [Issue(message: child.name, file: child.sourceLocation?.filePath, line: child.sourceLocation?.lineNumber)]
    }
  }
}

/// `file:///path#StartingLineNumber=6&StartingColumnNumber=25&…`, line and column counted from 0.
struct DocumentLocation {
  let file: String?
  let line: Int?
  let column: Int?

  init(url: String) {
    let components = URLComponents(string: url)
    file = components?.path
    var fragment = URLComponents()
    fragment.query = components?.fragment
    let items = fragment.queryItems ?? []
    func number(_ name: String) -> Int? { items.first { $0.name == name }?.value.flatMap(Int.init).map { $0 + 1 } }
    line = number("StartingLineNumber")
    column = number("StartingColumnNumber")
  }
}

private struct Tests: Decodable { let testNodes: [TestNode] }

private struct TestNode: Decodable {
  struct SourceLocation: Decodable {
    let filePath: String
    let lineNumber: Int
  }
  let nodeIdentifier: String?
  let nodeType: String
  let name: String
  let durationInSeconds: Double?
  let result: String?
  let sourceLocation: SourceLocation?
  let children: [TestNode]?
}

private struct BuildResults: Decodable {
  struct BuildIssue: Decodable {
    let message: String
    let sourceURL: String?
  }
  let errors: [BuildIssue]
}
