import SnapshotTesting
import XCTest

final class GreetingTests: XCTestCase {
  func testGreets() {
    assertSnapshot(of: "Hello, xct", as: .lines)
  }
}
