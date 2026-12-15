import Foundation

/// Reads a result bundle through `xcresulttool get test-results` and `get build-results`, the interface Apple documents
/// and versions (`--schema`). The test schema version is pinned, so every Xcode answers in the shape xct reads: 0.3.0 is
/// the oldest with the source location of a failure, and Xcode 26 knows nothing newer than 0.4.0.
public enum ResultBundle {
  static let testSchemaVersion = "0.3.0"

  public static func tests(at bundle: URL) throws -> [TestResult] {
    let data = try Shell.capture([
      "xcresulttool", "get", "test-results", "tests", "--path", bundle.path, "--schema-version", testSchemaVersion,
    ])
    return try parseTests(data)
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
        results.append(
          TestResult(
            id: "\(target)/\(identifier)", target: target, suite: path.joined(separator: "/"), name: name,
            status: status, duration: node.durationInSeconds ?? 0,
            issues: status == .failed ? failures(in: node) : []))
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
