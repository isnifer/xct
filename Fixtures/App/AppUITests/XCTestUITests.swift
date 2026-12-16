import XCTest

@MainActor final class CounterXCTests: XCTestCase {
  func testAddsTwo() {
    let app = XCUIApplication()
    app.launch()
    app.buttons["add"].activate()
    app.buttons["add"].activate()
    XCTAssertEqual(app.staticTexts["count"].label, "2")
  }

  func testFailsOnPurpose() {
    let app = XCUIApplication()
    app.launch()
    if ProcessInfo.processInfo.environment["APP_FAIL"] != nil {
      add(XCTAttachment(screenshot: app.screenshot()))
      XCTAssertEqual(app.staticTexts["count"].label, "5", "nothing added yet")
    }
  }
}
