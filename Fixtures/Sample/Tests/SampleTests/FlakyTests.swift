import XCTest

final class FlakyTests: XCTestCase {
  nonisolated(unsafe) static var attempts = 0

  /// With SAMPLE_FLAKY it fails the first time it runs in a process and passes after.
  func testPassesOnRetry() {
    guard ProcessInfo.processInfo.environment["SAMPLE_FLAKY"] != nil else { return }
    Self.attempts += 1
    XCTAssertGreaterThan(Self.attempts, 1, "fails the first time")
  }
}
