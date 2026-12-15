#if canImport(UIKit)
  import UIKit
  import XCTest

  /// Reads the system settings xct applies to a simulator, when a run says what to expect.
  final class SystemSettingsTests: XCTestCase {
    @MainActor func testSeesTheSimulatorSettings() {
      let environment = ProcessInfo.processInfo.environment
      if let reduceMotion = environment["SAMPLE_EXPECT_REDUCE_MOTION"] {
        XCTAssertEqual(UIAccessibility.isReduceMotionEnabled, reduceMotion == "1", "Reduce Motion")
      }
      if let style = environment["SAMPLE_EXPECT_STYLE"] {
        XCTAssertEqual(UIScreen.main.traitCollection.userInterfaceStyle == .dark ? "dark" : "light", style, "appearance")
      }
    }
  }
#endif
