import Foundation

/// The tests a built scheme has, as `xcodebuild test-without-building -enumerate-tests -test-enumeration-format json`
/// writes them: plan → target → class or suite (nested) → test.
public enum TestEnumeration {
  /// `Target/Suite/test()` of every test, in the order xcodebuild lists them.
  public static func identifiers(from data: Data) throws -> [String] {
    var identifiers: [String] = []
    func walk(_ node: Node, path: [String]) {
      switch node.kind {
      case "plan": node.children?.forEach { walk($0, path: path) }
      case "test": identifiers.append((path + [node.name]).joined(separator: "/"))
      default: node.children?.forEach { walk($0, path: path + [node.name]) }
      }
    }
    try JSONDecoder().decode(Output.self, from: data).values.forEach { walk($0, path: []) }
    var seen = Set<String>()
    return identifiers.filter { seen.insert($0).inserted }
  }

  /// A test matches when its identifier contains any filter, like vitest matches file paths.
  public static func select(_ identifiers: [String], matching filters: [String]) -> [String] {
    identifiers.filter { identifier in filters.contains { identifier.contains($0) } }
  }

  private struct Output: Decodable { let values: [Node] }

  private struct Node: Decodable {
    let kind: String
    let name: String
    let children: [Node]?
  }
}
