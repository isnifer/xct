import Foundation
import Testing

@testable import XctCore

/// The resources are real xcodebuild and xcresulttool output of Fixtures/Sample run with SAMPLE_FAIL and of
/// Fixtures/Broken, with the checkout path replaced by /work.
private func resource(_ name: String) throws -> Data {
  try Data(contentsOf: #require(Bundle.module.url(forResource: "Resources/\(name)", withExtension: nil)))
}

@Suite struct JSONObjectSplitterTests {
  @Test func cutsObjectsThatArriveInPieces() throws {
    let text = #"{"a":{"b":"}{\"x"},"c":1}  {"d":2}{"e""#
    var splitter = JSONObjectSplitter()
    var objects: [String] = []
    for piece in [text.prefix(7), text.dropFirst(7).prefix(20), text.dropFirst(27)] {
      objects += splitter.feed(Data(piece.utf8)).map { String(decoding: $0, as: UTF8.self) }
    }
    #expect(objects == [#"{"a":{"b":"}{\"x"},"c":1}"#, #"{"d":2}"#])
    #expect(splitter.feed(Data(#":3}"#.utf8)).map { String(decoding: $0, as: UTF8.self) } == [#"{"e":3}"#])
  }

  @Test func everyEventOfARealStreamDecodes() throws {
    var splitter = JSONObjectSplitter()
    let events = try splitter.feed(resource("stream.json")).map(StreamEvent.decode)
    let tests = events.compactMap { if case .testFinished(let test) = $0 { test } else { nil } }
    #expect(tests.count == 10)
    let failed = try #require(tests.first { $0.name == "testFailsOnPurpose()" })
    #expect(failed.id == "SampleTests/ArithmeticTests/testFailsOnPurpose()")
    #expect(failed.status == .failed)
    let nested = try #require(tests.first { $0.name == "addsNegative()" })
    #expect(nested.target == "SampleTests")
    #expect(nested.suite == "Addition/Nested")
    #expect(tests.filter { $0.status == .skipped }.map(\.name).sorted() == ["disabled()", "testSkips()"])
    #expect(events.contains(.suiteFinished(target: "SampleTests", suite: "Addition/Nested")))
    #expect(events.contains(.other))
  }
}

@Suite struct ResultBundleTests {
  @Test func testsCarryTheirTargetStatusAndFailures() throws {
    let tests = try ResultBundle.parseTests(resource("test-results.json"))
    #expect(tests.count == 9)
    #expect(Set(tests.map(\.target)) == ["SampleTests"])
    #expect(tests.count { $0.status == .failed } == 2)
    #expect(tests.count { $0.status == .skipped } == 2)
    let swiftTesting = try #require(tests.first { $0.id == "SampleTests/Addition/failsOnPurpose()" })
    #expect(
      swiftTesting.issues == [
        Issue(
          message: "Expectation failed: Sample.add(1, 1) == 3\nSample.add(1, 1) → 2",
          file: "/work/Sample/Tests/SampleTests/SwiftTestingTests.swift", line: 8)
      ])
    let nested = try #require(tests.first { $0.name == "addsNegative()" })
    #expect(nested.suite == "Addition/Nested")
    #expect(try tests.filter { $0.status != .failed }.allSatisfy(\.issues.isEmpty))
  }

  @Test func buildErrorsPointAtTheirSourceCountingFromOne() throws {
    #expect(
      try ResultBundle.parseBuildErrors(resource("build-results.json")) == [
        Issue(
          message: "Cannot convert value of type 'String' to specified type 'Int'",
          file: "/work/Broken/Sources/Broken/Broken.swift", line: 1, column: 26)
      ])
  }
}

@Suite struct TestEnumerationTests {
  @Test func identifiersAreWhatOnlyTestingTakes() throws {
    let identifiers = try TestEnumeration.identifiers(from: resource("enumeration.json"))
    #expect(identifiers.contains("SampleTests/Addition/Nested/addsNegative()"))
    #expect(identifiers.contains("SampleTests/ArithmeticTests/testAdds()"))
    #expect(identifiers.count == 9)
  }

  @Test func aTestMatchesWhenItsIdentifierContainsAnyFilter() {
    let identifiers = ["T/A/one()", "T/A/two()", "T/B/one()"]
    #expect(TestEnumeration.select(identifiers, matching: ["B/", "two"]) == ["T/A/two()", "T/B/one()"])
    #expect(TestEnumeration.select(identifiers, matching: ["none"]).isEmpty)
  }
}

@Suite struct XcodebuildLogTests {
  @Test func errorsComeFromXcodebuildAndTestingFailedLines() throws {
    let log = FileManager.default.temporaryDirectory.appending(path: "xct-\(UUID()).log")
    defer { try? FileManager.default.removeItem(at: log) }
    try """
      xcodebuild: error: The workspace named "Broken" does not contain a scheme named "Broken".
      noise
      Testing failed:
      \tEarly unexpected exit, operation never finished bootstrapping
      \tEarly unexpected exit, operation never finished bootstrapping

      ** TEST FAILED **
      """.write(to: log, atomically: true, encoding: .utf8)
    #expect(
      Xcodebuild.errors(inLog: log).map(\.message) == [
        "The workspace named \"Broken\" does not contain a scheme named \"Broken\".",
        "Early unexpected exit, operation never finished bootstrapping",
      ])
  }
}
