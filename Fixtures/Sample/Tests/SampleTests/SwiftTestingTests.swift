import Foundation
import Sample
import Testing

@Suite struct Addition {
  @Test func addsZero() { #expect(Sample.add(1, 0) == 1) }
  @Test func failsOnPurpose() {
    if ProcessInfo.processInfo.environment["SAMPLE_FAIL"] != nil { #expect(Sample.add(1, 1) == 3) }
  }
  @Test(.disabled("not yet")) func disabled() {}
  @Test(arguments: [1, 2]) func addsArguments(value: Int) { #expect(Sample.add(value, 0) == value) }

  @Suite struct Nested {
    @Test func addsNegative() { #expect(Sample.add(-1, 1) == 0) }
  }
}
