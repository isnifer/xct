import Sample
import XCTest

final class ArithmeticTests: XCTestCase {
  func testAdds() { XCTAssertEqual(Sample.add(2, 2), 4) }
  func testFailsOnPurpose() {
    if ProcessInfo.processInfo.environment["SAMPLE_FAIL"] != nil { XCTAssertEqual(Sample.add(2, 2), 5, "two and two"); add(XCTAttachment(string: "two and two")) }
    XCTAssertNotEqual(ProcessInfo.processInfo.environment["SNAPSHOT_TESTING_RECORD"], "failed", "snapshots record")
  }
  func testSkips() throws { throw XCTSkip("not on this machine") }
  func testTakesTime() {
    if ProcessInfo.processInfo.environment["SAMPLE_IGNORES_CTRL_C"] != nil { signal(SIGINT, SIG_IGN) }
    if let seconds = ProcessInfo.processInfo.environment["SAMPLE_SLOW"].flatMap(UInt32.init) { sleep(seconds) }
  }
}
