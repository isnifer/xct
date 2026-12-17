import Foundation
import Testing

@testable import XctCore

/// The resources are real xcodebuild and xcresulttool output of Fixtures/Sample run with SAMPLE_FAIL, of Fixtures/App
/// run with APP_FAIL (attachments-manifest.json) and of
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
    #expect(tests.allSatisfy { $0.status == .failed || $0.issues.isEmpty })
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

  @Test func aRunnerThatDiesWhileListingIsAnErrorNotZeroTests() {
    #expect(throws: XctError.self) { try TestEnumeration.identifiers(from: resource("enumeration-runner-killed.json")) }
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

@Suite struct SnapshotTests {
  // The messages swift-snapshot-testing 1.19.7 fails a test with (Sources/SnapshotTesting/AssertSnapshot.swift).
  let recorded = """
    Record mode is on. Automatically recorded snapshot: …

    open "file:///work/Tests/__Snapshots__/A/testB.1.png"

    Turn record mode off and re-run "testB" to assert against the newly-recorded snapshot
    """
  let new = """
    No reference was found on disk. Automatically recorded snapshot: …

    open "file:///work/Tests/__Snapshots__/A/testB.1.png"

    Re-run "testB" to assert against the newly-recorded snapshot.
    """
  let refused = "No reference was found on disk. New snapshot was not recorded because recording is disabled"
  let changed = "Snapshot does not match reference.\n\n@@ -1 +1 @@"
  let rewritten = "Snapshot \"dark\" does not match reference. A new snapshot was automatically recorded.\n\n@@ -1 +1 @@"

  @Test func messagesTellWhatHappenedToTheSnapshot() {
    #expect(Snapshots.change(of: recorded) == .written)
    #expect(Snapshots.change(of: new) == .written)
    #expect(Snapshots.change(of: refused) == .failed)
    #expect(Snapshots.change(of: changed) == .failed)
    #expect(Snapshots.change(of: rewritten) == .updated)
    #expect(Snapshots.change(of: "XCTAssertEqual failed") == nil)
    #expect(Snapshots.file(in: new) == "/work/Tests/__Snapshots__/A/testB.1.png")
  }

  func test(_ messages: [String]) -> TestResult {
    TestResult(
      id: "T/A/testB()", target: "T", suite: "A", name: "testB()", status: .failed, duration: 0,
      issues: messages.map { Issue(message: $0) })
  }

  @Test func aTestThatOnlyRecordedSnapshotsPasses() {
    #expect(Snapshots.settle(test([new, rewritten])).status == .passed)
    #expect(Snapshots.settle(test([new, changed])).status == .failed)
    #expect(Snapshots.settle(test([new, "XCTAssertEqual failed"])).status == .failed)
    #expect(Snapshots.settle(test([])).status == .failed)
  }

  @Test func updateRewritesAndCINeverWrites() {
    #expect(Snapshots.recordMode(update: true, environment: ["CI": "true"]) == "failed")
    #expect(Snapshots.recordMode(update: false, environment: ["CI": "true"]) == "never")
    #expect(Snapshots.recordMode(update: false, environment: ["CI": "false"]) == nil)
    #expect(Snapshots.recordMode(update: false, environment: [:]) == nil)
  }
}

@Suite struct HintTests {
  @Test func recognisedFailuresSayWhatToDo() {
    #expect(Hints.hint(for: "Test exceeded execution time allowance of 1 minute")?.contains("execution time allowance") == true)
    #expect(Hints.hint(for: "SecItemAdd failed: -34018")?.contains("host app") == true)
    #expect(Hints.hint(for: "Snapshot does not match reference.")?.contains("xct -u") == true)
    #expect(
      Hints.hint(for: "The test runner exited with code 75 before finishing running tests.")?.contains("TestScoping") == true)
    #expect(Hints.hint(for: "XCTAssertEqual failed") == nil)
    #expect(Hints.annotate(Issue(message: "x", hint: "kept")).hint == "kept")
  }
}

@Suite struct RetryTests {
  /// The shape `xcresulttool get test-results tests` gives a test retried with -retry-tests-on-failure (Xcode 27.2).
  let retried = Data(
    """
    {"testNodes": [{"nodeType": "Test Plan", "name": "Sample", "result": "Passed", "children": [
      {"nodeType": "Unit test bundle", "name": "SampleTests", "result": "Passed", "children": [
        {"nodeType": "Test Suite", "name": "FlakyTests", "result": "Passed", "children": [
          {"nodeType": "Test Case", "name": "testPassesOnRetry()", "nodeIdentifier": "FlakyTests/testPassesOnRetry()",
           "result": "Passed", "durationInSeconds": 0.26, "children": [
            {"nodeType": "Repetition", "name": "First Run", "result": "Failed", "children": [
              {"nodeType": "Failure Message", "name": "fails the first time", "result": "Failed"}]},
            {"nodeType": "Repetition", "name": "Retry 1", "result": "Passed"}]}]}]}]}]}
    """.utf8)

  @Test func aTestThatPassesOnARetryIsFlaky() throws {
    let tests = try ResultBundle.parseTests(retried)
    #expect(tests.map(\.status) == [.passed])
    #expect(tests.map(\.failedAttempts) == [1])
    #expect(tests.first?.issues.map(\.message) == ["fails the first time"])
  }

  @Test func retryAndRepeatBecomeIterations() {
    #expect(RunOptions().iterationArguments(retry: 0) == [])
    #expect(RunOptions().iterationArguments(retry: 2) == ["-retry-tests-on-failure", "-test-iterations", "3"])
    #expect(RunOptions(retry: 1).iterationArguments(retry: 2) == ["-retry-tests-on-failure", "-test-iterations", "2"])
    #expect(RunOptions(repeatCount: 5).iterationArguments(retry: 2) == ["-run-tests-until-failure", "-test-iterations", "5"])
  }
}

@Suite struct CoverageTests {
  /// The fields of `xcrun xccov view --report --json` xct reads (Xcode 27.2).
  let report = Data(
    """
    {"coveredLines": 20, "executableLines": 31, "lineCoverage": 0.645, "targets": [
      {"name": "Sample", "coveredLines": 1, "executableLines": 1, "lineCoverage": 1, "files": []},
      {"name": "SampleTests.xctest", "coveredLines": 19, "executableLines": 30, "lineCoverage": 0.633, "files": []},
      {"name": "Kit", "coveredLines": 1, "executableLines": 4, "lineCoverage": 0.25, "files": []}]}
    """.utf8)

  @Test func testTargetsAreLeftOut() throws {
    let coverage = try CoverageReport.parse(report, testTargets: ["SampleTests"], only: nil, threshold: 50)
    #expect(coverage.targets.map(\.name) == ["Kit", "Sample"])
    #expect(coverage.percent == 40)
    #expect(!coverage.meetsThreshold)
  }

  @Test func namedTargetsAreTheOnlyOnes() throws {
    let coverage = try CoverageReport.parse(report, testTargets: ["SampleTests"], only: ["Sample"], threshold: 100)
    #expect(coverage.targets.map(\.name) == ["Sample"])
    #expect(coverage.meetsThreshold)
  }
}

@Suite struct WorkerSplitTests {
  @Test func keepsSuitesWholeAndGivesTheLongestFirstToTheLeastLoadedWorker() {
    let shards = Runner.split(
      ["T/Slow/a()", "T/Slow/b()", "T/Mid/a()", "T/Fast/a()", "T/Fast/b()", "T/Fast/c()"], into: 2,
      durations: ["T/Slow/a()": 50, "T/Slow/b()": 40, "T/Mid/a()": 60, "T/Fast/a()": 10, "T/Fast/b()": 10, "T/Fast/c()": 10])
    #expect(shards == [["T/Slow/a()", "T/Slow/b()"], ["T/Mid/a()", "T/Fast/a()", "T/Fast/b()", "T/Fast/c()"]])
  }

  @Test func countsATestWithoutADurationAsTheMeanOfTheKnownOnes() {
    let shards = Runner.split(["T/New/a()", "T/Old/a()", "T/Old/b()"], into: 2, durations: ["T/Old/a()": 3, "T/Old/b()": 1])
    #expect(shards == [["T/Old/a()", "T/Old/b()"], ["T/New/a()"]])
  }

  @Test func usesNoMoreWorkersThanSuites() {
    #expect(Runner.split(["T/Only/a()", "T/Only/b()"], into: 4, durations: [:]) == [["T/Only/a()", "T/Only/b()"]])
  }
}

@Suite struct AttachmentTests {
  @Test func theFilesOfEachFailedTestAreFoundByItsIdentifier() throws {
    func failed(_ suite: String, _ name: String) -> TestResult {
      TestResult(
        id: "AppUITests/\(suite)/\(name)", target: "AppUITests", suite: suite, name: name, status: .failed, duration: 0,
        issues: [])
    }
    let tests = [failed("CounterXCTests", "testFailsOnPurpose()"), failed("ServerSuiteTests", "readsAMissingElement()")]
    let files = try ResultBundle.parseAttachments(
      resource("attachments-manifest.json"), of: tests, directory: URL(fileURLWithPath: "/out"))
    #expect(
      files == [
        "AppUITests/CounterXCTests/testFailsOnPurpose()": [
          "/out/2AC15503-0432-4F90-A234-EC90E026B897.png", "/out/2C61AF72-CC3B-41E1-83B9-07C08A7A91F6.mp4",
        ],
        "AppUITests/ServerSuiteTests/readsAMissingElement()": [
          "/out/7D5DE8EC-53C4-49AA-BE04-21D9AE92EF65.txt", "/out/F2B4436A-0BD7-40FF-B90E-63F22D2A026B.txt",
          "/out/F37E0293-7C0D-46EF-9CC9-950C4DBF9C7E.jpeg", "/out/30B8880C-FF41-46C2-B58E-8616ECD6E7BF.jpeg",
        ],
      ])
  }

  @Test func aCrashedRunnerKeepsItsCrashLog() throws {
    let manifest = #"""
      [{"attachments": [{"exportedFileName": "B4.ips"}], "testIdentifier": "AppUITests-Runner (63234) encountered an error"}]
      """#
    let runner = TestResult(
      id: "AppUITests/AppUITests-Runner (63234) encountered an error", target: "AppUITests", suite: "",
      name: "AppUITests-Runner (63234) encountered an error", status: .failed, duration: 0, issues: [])
    let files = try ResultBundle.parseAttachments(Data(manifest.utf8), of: [runner], directory: URL(fileURLWithPath: "/out"))
    #expect(files == [runner.id: ["/out/B4.ips"]])
  }
}
