import XCUIAutomation

extension XCUIElement {
  /// Waits for the element with await between looks, never in one synchronous XCUI wait. A Swift Testing test can
  /// start inside XCTest's UI teardown of the test before; that teardown ends only when the test awaits, and after 30 s
  /// it interrupts any XCUI wait still running inside it, which then returns false at once.
  func appears(within timeout: Duration) async throws -> Bool {
    let deadline = ContinuousClock.now + timeout
    while ContinuousClock.now < deadline {
      if exists { return true }
      try await Task.sleep(for: .milliseconds(250))
    }
    return exists
  }
}
