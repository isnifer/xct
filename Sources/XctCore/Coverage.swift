import Foundation

/// Line coverage of a run, from `xcrun xccov view --report --json` on its result bundle.
public struct CoverageReport: Codable, Equatable, Sendable {
  public struct Target: Codable, Equatable, Sendable {
    public let name: String
    public let coveredLines: Int
    public let executableLines: Int
  }

  public let targets: [Target]
  /// The minimum percent of `coverage.lines`, if any.
  public let threshold: Double?

  public var coveredLines: Int { targets.reduce(0) { $0 + $1.coveredLines } }
  public var executableLines: Int { targets.reduce(0) { $0 + $1.executableLines } }
  public var percent: Double { executableLines == 0 ? 100 : Double(coveredLines) * 100 / Double(executableLines) }
  public var meetsThreshold: Bool { threshold.map { percent >= $0 } ?? true }

  /// The code targets of the report: the ones `only` names, else all but the test targets.
  static func parse(_ data: Data, testTargets: Set<String>, only: [String]?, threshold: Double?) throws -> CoverageReport {
    struct Report: Decodable { let targets: [Target] }
    let all = try JSONDecoder().decode(Report.self, from: data).targets
    // xccov names a target by its product, e.g. "SampleTests.xctest" or "App.app", on some Xcode versions.
    func name(_ target: Target) -> String { String(target.name.prefix { $0 != "." }) }
    let chosen = all.filter { target in only.map { $0.contains(name(target)) } ?? !testTargets.contains(name(target)) }
    return CoverageReport(
      targets: chosen.map { Target(name: name($0), coveredLines: $0.coveredLines, executableLines: $0.executableLines) }
        .sorted { $0.name < $1.name },
      threshold: threshold)
  }

  static func read(bundle: URL, testTargets: Set<String>, only: [String]?, threshold: Double?) throws -> CoverageReport {
    try parse(
      Shell.capture(["xccov", "view", "--report", "--json", bundle.path]), testTargets: testTargets, only: only,
      threshold: threshold)
  }
}
