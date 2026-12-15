import Foundation

/// Snapshot tests of swift-snapshot-testing (github.com/pointfreeco/swift-snapshot-testing): the record mode xct sets
/// and the failures it reads. The library fails a test that records a snapshot; like vitest, xct counts that test as
/// passed and lists the snapshot it wrote.
public enum Snapshots {
  /// The library reads its record mode from this variable of the test process.
  static let recordVariable = "SNAPSHOT_TESTING_RECORD"

  public enum Change: String, Codable, Sendable {
    /// A new reference: there was none.
    case written
    /// A reference rewritten because the snapshot no longer matched it (`--update`).
    case updated
    /// A snapshot that does not match its reference, or has none and may not record one.
    case failed
  }

  /// The record mode of a run: `failed` rewrites what does not match and writes what is missing; `never` writes
  /// nothing, as vitest does on CI; otherwise the library's default, which writes only what is missing.
  static func recordMode(update: Bool, environment: [String: String] = ProcessInfo.processInfo.environment) -> String? {
    if update { return "failed" }
    if let ci = environment["CI"], !ci.isEmpty, ci != "false", ci != "0" { return "never" }
    return nil
  }

  /// What a failure message of the library says happened to a snapshot; nil for any other failure.
  static func change(of message: String) -> Change? {
    if message.contains("does not match reference.") {
      return message.contains("A new snapshot was automatically recorded.") ? .updated : .failed
    }
    if message.contains("No reference was found on disk.") {
      return message.contains("Automatically recorded snapshot") ? .written : .failed
    }
    if message.contains("Record mode is on. Automatically recorded snapshot") { return .written }
    return nil
  }

  /// The reference file a message names, from its `open "file://…"` line.
  static func file(in message: String) -> String? {
    guard let match = message.firstMatch(of: /open "(file:\/\/[^"]+)"/) else { return nil }
    return URL(string: String(match.1))?.path
  }

  /// Marks a failed test passed when every failure of it is a snapshot the library recorded.
  static func settle(_ test: TestResult) -> TestResult {
    guard test.status == .failed, !test.issues.isEmpty else { return test }
    let changes = test.issues.map { change(of: $0.message) }
    guard changes.allSatisfy({ $0 == .written || $0 == .updated }) else { return test }
    var settled = test
    settled.status = .passed
    return settled
  }
}

/// The snapshots one run wrote, rewrote or found wrong.
public struct SnapshotSummary: Codable, Equatable, Sendable {
  public struct Entry: Codable, Equatable, Sendable {
    public let test: String
    public let change: Snapshots.Change
    public let file: String?
  }

  public let entries: [Entry]

  public init(_ tests: [TestResult]) {
    entries = tests.flatMap { test in
      test.issues.compactMap { issue in
        Snapshots.change(of: issue.message).map { Entry(test: test.id, change: $0, file: Snapshots.file(in: issue.message)) }
      }
    }
  }

  public func count(_ change: Snapshots.Change) -> Int { entries.count { $0.change == change } }
}
