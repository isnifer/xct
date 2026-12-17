import XCUIAutomation

extension XCUIElement {
  /// Waits for the element with await between looks, never in one synchronous XCUI wait. A Swift Testing test can
  /// start inside XCTest's UI teardown of the test before, which runs while the main run loop gets a turn. A teardown
  /// that needs more than 30 s times out there and interrupts every XCUI wait still running inside it: they return false
  /// at once. The first await lets it finish, so `appears` yields before its first look even when the element is there.
  func appears(within timeout: Duration) async throws -> Bool {
    await Task.yield()
    let deadline = ContinuousClock.now + timeout
    while ContinuousClock.now < deadline {
      if exists { return true }
      try await Task.sleep(for: .milliseconds(250))
    }
    return exists
  }
}
