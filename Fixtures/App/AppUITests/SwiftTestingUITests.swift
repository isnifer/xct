import Testing
import XCUIAutomation

@MainActor final class CounterTests {
  let app = XCUIApplication()

  init() { app.launch() }

  isolated deinit { app.terminate() }

  @Test func addsOne() {
    app.buttons["add"].activate()
    #expect(app.staticTexts["count"].label == "1")
  }

  @Test(arguments: [1, 2, 3]) func addsTimes(count: Int) {
    for _ in 0..<count { app.buttons["add"].activate() }
    #expect(app.staticTexts["count"].label == "\(count)")
  }
}
