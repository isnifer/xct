import Foundation
import Testing
import XCUIAutomation

@MainActor @Suite(.serialized) final class LongTestSuiteTests {
  let app = XCUIApplication()

  init() async {
    await awaitPreviousUITeardown()
    app.launch()
  }

  isolated deinit { app.terminate() }

  @Test func addsOne() {
    app.buttons["add"].activate()
    #expect(app.staticTexts["count"].label == "1")
  }

  @Test func holdsTheMainThreadPastTheStallTimeout() {
    app.buttons["add"].activate()
    sleep(40)
    app.buttons["add"].activate()
    #expect(app.staticTexts["count"].label == "2")
  }
}
