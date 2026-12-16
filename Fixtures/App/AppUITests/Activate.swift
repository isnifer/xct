import XCUIAutomation

extension XCUIElement {
  /// Taps on iOS; on tvOS moves the focus to the element with the remote and presses select.
  @MainActor func activate() {
    #if os(tvOS)
      for direction in [XCUIRemote.Button.down, .up] {
        for _ in 0..<5 where !hasFocus { XCUIRemote.shared.press(direction) }
      }
      XCUIRemote.shared.press(.select)
    #else
      tap()
    #endif
  }
}
