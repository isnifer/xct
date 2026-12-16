import Foundation
import Testing
import XCUIAutomation

@MainActor @Suite(.serialized, .endsAppAfterEachTest) struct LongTestSuiteTests {
  let app = XCUIApplication()

  init() {
    app.launch()
  }

  @Test func addsOne() {
    app.buttons["add"].activate()
    #expect(app.staticTexts["count"].label == "1")
  }

  /// Waits with await: the main actor stays free for XCTest's teardown of the test before and its automation. A
  /// blocking sleep over 30 s there ends the app and the runner.
  @Test func waitsPastTheStallTimeout() async throws {
    app.buttons["add"].activate()
    try await Task.sleep(for: .seconds(40))
    app.buttons["add"].activate()
    #expect(app.staticTexts["count"].label == "2")
  }
}
