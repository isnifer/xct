import Foundation

public enum TestStatus: String, Codable, Sendable {
  case passed, failed, skipped
}

public struct Issue: Codable, Equatable, Sendable {
  public let message: String
  public let file: String?
  public let line: Int?
  public let column: Int?
  /// What to do about it, when xct recognises the failure.
  public var hint: String?

  public init(message: String, file: String? = nil, line: Int? = nil, column: Int? = nil, hint: String? = nil) {
    self.message = message
    self.file = file
    self.line = line
    self.column = column
    self.hint = hint
  }
}

public struct TestResult: Codable, Equatable, Sendable {
  /// `Target/Suite/test()`: what `xct <filter>` matches and `-only-testing:` takes.
  public let id: String
  public let target: String
  /// The suite path inside the target, nested suites joined by `/`.
  public let suite: String
  public let name: String
  public var status: TestStatus
  public let duration: Double
  public var issues: [Issue]
  /// Attempts that failed before the test passed on a retry: above 0, the test is flaky.
  public var failedAttempts = 0
  /// Files Xcode attached to the failed test: screenshots, screen recordings, element descriptions.
  public var attachments: [String] = []
}

public enum RunOutcome: String, Codable, Sendable {
  case passed, failed, buildFailed, noTests, interrupted

  /// The process exit status of an outcome; the worst outcome of all runs decides how xct exits.
  public var exitCode: Int32 {
    switch self {
    case .passed: 0
    case .failed, .noTests: 1
    case .buildFailed: 2
    case .interrupted: 130
    }
  }
}

public struct RunReport: Codable, Sendable {
  public let name: String
  public let scheme: String
  public let destination: String
  public var outcome: RunOutcome
  public var buildDuration: Double
  public var testDuration: Double
  public var tests: [TestResult]
  /// Build errors, and failures no test owns (a crashed test runner, xcodebuild refusing the arguments).
  public var errors: [Issue]
  public var logPath: String
  public var resultBundlePath: String?
  public var snapshots = SnapshotSummary([])
  public var coverage: CoverageReport?
  /// Which pass over every test this is, with `--iterations`.
  public var iteration: Int?

  public func count(_ status: TestStatus) -> Int { tests.count { $0.status == status } }
}
