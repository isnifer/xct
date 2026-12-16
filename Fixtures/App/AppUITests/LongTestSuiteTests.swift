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

  /// Waits 40 s with await only: the main actor stays free for XCTest's teardown of the test before, which this test
  /// starts inside. A blocking sleep or synchronous XCUI waits for 30 s there end the app, or have the teardown
  /// interrupt the waits.
  @Test func waitsPastTheStallTimeout() async throws {
    let start = ContinuousClock.now
    while ContinuousClock.now - start < .seconds(40) {
      app.buttons["add"].activate()
      let looked = ContinuousClock.now
      #expect(try await !app.staticTexts["missing"].appears(within: .seconds(2)))
      #expect(ContinuousClock.now - looked >= .seconds(2), "the wait was cut short")
    }
    #expect(app.staticTexts["count"].label != "0")
  }
}
