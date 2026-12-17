import Foundation
import Synchronization
import Testing

@testable import XctCore

/// Runs a built xct on the fixture packages on the Mac: what a user or an agent sees and the exit status. Each test
/// builds and runs real tests, so they run only when XCT_BINARY names the binary:
/// `mise run test:integration`, which runs them with xct itself and hands the binary over as TEST_RUNNER_XCT_BINARY.
@Suite(.enabled(if: ProcessInfo.processInfo.environment["XCT_BINARY"] != nil), .serialized)
struct CommandTests {
  static let package = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent()

  struct Result {
    let status: Int32
    let output: String
  }

  func xct(_ arguments: [String], in fixture: String, environment: [String: String] = [:]) throws -> Result {
    let process = try start(arguments, in: fixture, environment: environment)
    let output = process.output.fileHandleForReading.readDataToEndOfFile()
    process.process.waitUntilExit()
    return Result(status: process.process.terminationStatus, output: String(decoding: output, as: UTF8.self))
  }

  func start(_ arguments: [String], in fixture: String, environment: [String: String] = [:]) throws -> (
    process: Process, output: Pipe
  ) {
    let binary = URL(fileURLWithPath: try #require(ProcessInfo.processInfo.environment["XCT_BINARY"]))
    let process = Process()
    process.executableURL = binary
    process.arguments = arguments
    process.currentDirectoryURL = Self.package.appending(path: "Fixtures/\(fixture)")
    // CI keeps snapshot tests from writing references; these tests check what a developer's machine does.
    // An agent running these tests would get the minimal report: they check what a developer sees unless told.
    process.environment = ProcessInfo.processInfo.environment
      .filter { $0.key != "FORCE_COLOR" && $0.key != "CI" && !CodingAgent.variables.contains($0.key) }
      .merging(environment) { $1 }
    let pipe = Pipe()
    process.standardOutput = pipe
    try process.run()
    return (process, pipe)
  }

  /// Two agents on one Mac: the second xct builds in a folder of its own instead of the first one's DerivedData.
  @Test func aSecondXctBuildsInItsOwnFolder() throws {
    let folder = Runner.artifactsDirectory(root: Self.package.appending(path: "Fixtures/Sample"), run: "derived data 2")
    try? FileManager.default.removeItem(at: folder)
    let first = try start(["--run", "slow", "testTakesTime"], in: "Sample")
    let second = try xct(["--run", "sample", "Nested"], in: "Sample")
    _ = first.output.fileHandleForReading.readDataToEndOfFile()
    first.process.waitUntilExit()
    #expect(first.process.terminationStatus == 0)
    #expect(second.status == 0)
    #expect(FileManager.default.fileExists(atPath: folder.path))
  }

  /// Like vitest: a missing reference is written and the test passes, a changed one fails, `--update` rewrites it.
  @Test func snapshotsAreWrittenComparedAndUpdated() throws {
    let references = Self.package.appending(path: "Fixtures/Snapshots/Tests/SnapshotsTests/__Snapshots__")
    let reference = references.appending(path: "GreetingTests/testGreets.1.txt")
    try? FileManager.default.removeItem(at: references)

    let written = try xct([], in: "Snapshots")
    #expect(written.status == 0)
    #expect(written.output.contains(" + SnapshotsTests/GreetingTests/testGreets() ❯ Tests/SnapshotsTests/__Snapshots__/GreetingTests/testGreets.1.txt"))
    #expect(written.output.contains(" Snapshots 1 written"))
    #expect(try String(contentsOf: reference, encoding: .utf8) == "Hello, xct")

    try "Hello, someone else".write(to: reference, atomically: true, encoding: .utf8)
    let changed = try xct([], in: "Snapshots")
    #expect(changed.status == 1)
    #expect(changed.output.contains("FAIL SnapshotsTests/GreetingTests/testGreets()"))
    #expect(changed.output.contains(" Snapshots 1 failed"))
    #expect(changed.output.contains("  hint: If the change is intended, run xct -u to rewrite the reference"))

    let updated = try xct(["-u"], in: "Snapshots")
    #expect(updated.status == 0)
    #expect(updated.output.contains(" ~ SnapshotsTests/GreetingTests/testGreets()"))
    #expect(updated.output.contains(" Snapshots 1 updated"))
    #expect(try String(contentsOf: reference, encoding: .utf8) == "Hello, xct")
    try FileManager.default.removeItem(at: references)
  }

  // Totals differ between Xcode versions (parameterized tests count per argument on some), so tests check lines that
  // do not depend on them.
  @Test func passingTestsExitWithZero() throws {
    let result = try xct(["--run", "sample"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output.contains(" ✓ SampleTests/ArithmeticTests (4 tests)"))
    #expect(result.output.contains(" passed | 2 skipped ("))
    #expect(!result.output.contains("\u{1B}["))
  }

  @Test func failingTestsExitWithOneAndShowWhere() throws {
    let result = try xct(["--run", "failing"], in: "Sample")
    #expect(result.status == 1)
    #expect(result.output.contains("FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()"))
    // A failure does not hold the run for up to 10 minutes while xcodebuild collects a sysdiagnose.
    let log = Runner.artifactsDirectory(root: Self.package.appending(path: "Fixtures/Sample"), run: "failing-mac")
      .appending(path: "test.log")
    #expect(try String(contentsOf: log, encoding: .utf8).contains("-collect-test-diagnostics never"))
    if try ResultBundle.hasSourceLocations(ResultBundle.schemaVersion()) {
      #expect(result.output.contains("  ❯ Tests/SampleTests/ArithmeticTests.swift:7"))
    }
    #expect(result.output.contains("XCTAssertEqual failed: (\"4\") is not equal to (\"5\") - two and two"))
    #expect(result.output.contains(" Tests     2 failed | "))
  }

  @Test func anAgentGetsOnlyTheFailuresAndRerunsThemWithLastFailed() throws {
    let failing = try xct(["--run", "failing"], in: "Sample", environment: ["AI_AGENT": "claude"])
    #expect(failing.status == 1)
    #expect(failing.output.contains("FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()"))
    #expect(failing.output.contains(" rerun: xct --last-failed"))
    #expect(failing.output.contains(" Tests     2 failed | "))
    #expect(!failing.output.contains("RUN "))
    #expect(!failing.output.contains(" ✓ "))
    #expect(!failing.output.contains("Duration"))

    let rerun = try xct(["--run", "failing", "--last-failed", "--reporter", "verbose"], in: "Sample")
    #expect(rerun.status == 1)
    #expect(rerun.output.contains(" Tests     2 failed | 0 passed (2)"))
  }

  @Test func iterationsRunEveryTestAgainAndKeepEachPassLog() throws {
    let result = try xct(["--run", "failing", "--iterations", "2"], in: "Sample")
    #expect(result.status == 1)
    #expect(result.output.contains("RUN failing · iteration 2"))
    #expect(result.output.contains(" × failing · mac SampleTests/ArithmeticTests/testFailsOnPurpose() failed in 2 of 2: 1, 2"))
    #expect(result.output.contains(" Iterations 2 failed | 0 passed (2)"))
    let artifacts = Runner.artifactsDirectory(root: Self.package.appending(path: "Fixtures/Sample"), run: "failing-mac-iteration-1")
    #expect(FileManager.default.fileExists(atPath: artifacts.appending(path: "test.log").path))
  }

  @Test func aFilterRunsOnlyMatchingTests() throws {
    let result = try xct(["--run", "sample", "Nested", "--reporter", "verbose"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output.contains(" ✓ SampleTests/Addition/Nested/addsNegative()"))
    #expect(result.output.contains(" Tests     1 passed (1)"))
  }

  @Test func noMatchingTestExitsWithOneUnlessAllowed() throws {
    #expect(try xct(["--run", "sample", "NoSuchTest"], in: "Sample").status == 1)
    #expect(try xct(["--run", "sample", "NoSuchTest", "--pass-with-no-tests"], in: "Sample").status == 0)
  }

  @Test func aBrokenBuildExitsWithTwoAndShowsTheError() throws {
    let result = try xct([], in: "Broken")
    #expect(result.status == 2)
    #expect(result.output.contains("BUILD FAILED Broken-Package"))
    #expect(result.output.contains(" × Cannot convert value of type 'String' to specified type 'Int'"))
    #expect(result.output.contains("  ❯ Sources/Broken/Broken.swift:1:26"))
  }

  @Test func theJSONReportIsTheWholeStandardOutput() throws {
    let result = try xct(["--run", "failing", "--reporter", "json"], in: "Sample")
    #expect(result.status == 1)
    let document = try #require(
      try JSONSerialization.jsonObject(with: Data(result.output.utf8)) as? [String: Any])
    #expect(document["success"] as? Bool == false)
    let run = try #require((document["runs"] as? [[String: Any]])?.first)
    #expect(run["outcome"] as? String == "failed")
    let failed = (run["tests"] as? [[String: Any]])?.filter { $0["status"] as? String == "failed" } ?? []
    #expect(failed.compactMap { $0["id"] as? String }.sorted() == [
      "SampleTests/Addition/failsOnPurpose()", "SampleTests/ArithmeticTests/testFailsOnPurpose()",
    ])
    #expect(failed.allSatisfy { ($0["issues"] as? [Any])?.isEmpty == false })
  }

  @Test func junitGoesToItsFileAndTheHumanReportStays() throws {
    let file = FileManager.default.temporaryDirectory.appending(path: "xct-junit-\(UUID()).xml")
    defer { try? FileManager.default.removeItem(at: file) }
    let result = try xct(
      ["--run", "failing", "--reporter", "default", "--reporter", "junit", "--output-file", "junit=\(file.path)"],
      in: "Sample")
    #expect(result.status == 1)
    #expect(result.output.contains("FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()"))
    let xml = try Data(contentsOf: file)
    #expect(XMLParser(data: xml).parse())
    #expect(String(decoding: xml, as: UTF8.self).contains(#"name="testFailsOnPurpose()""#))
  }

  @Test func twoMachineReportsCannotShareStandardOutput() throws {
    #expect(try xct(["--run", "sample", "--reporter", "json", "--reporter", "junit"], in: "Sample").status == 64)
  }

  @Test func aRetriedTestThatPassesIsFlakyNotFailed() throws {
    let retried = try xct(["--run", "flaky", "PassesOnRetry", "--retry", "1"], in: "Sample")
    #expect(retried.status == 0)
    #expect(retried.output.contains(" ↻ SampleTests/FlakyTests/testPassesOnRetry() passed after 1 failed attempt"))
    #expect(retried.output.contains(" Tests     1 passed | 1 flaky (1)"))
    #expect(try xct(["--run", "flaky", "PassesOnRetry"], in: "Sample").status == 1)
  }

  @Test func repeatFindsAFlakyTest() throws {
    #expect(try xct(["--run", "flaky", "PassesOnRetry", "--repeat", "3"], in: "Sample").status == 1)
    #expect(try xct(["--run", "sample", "Addition", "--repeat", "3"], in: "Sample").status == 0)
    #expect(try xct(["--run", "sample", "--repeat", "3", "--retry", "1"], in: "Sample").status == 64)
  }

  @Test func coverageBelowItsThresholdFailsTheRun() throws {
    let covered = try xct(["--run", "covered"], in: "Sample")
    #expect(covered.status == 0)
    #expect(covered.output.contains(" 100.00%  all (1/1), needs 100%"))
    let under = try xct(["--run", "undercovered"], in: "Sample")
    #expect(under.status == 1)
    #expect(under.output.contains("is below the 90% of coverage.lines"))
  }

  /// `xct init` asks on standard input, writes the configuration in the order a reader expects, then checks it.
  @Test func initWritesTheConfigurationFromTheAnswersAndChecksIt() throws {
    let binary = URL(fileURLWithPath: try #require(ProcessInfo.processInfo.environment["XCT_BINARY"]))
    let directory = FileManager.default.temporaryDirectory.appending(path: "xct-init-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: directory) }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for item in ["Package.swift", "Sources", "Tests"] {
      try FileManager.default.copyItem(
        at: Self.package.appending(path: "Fixtures/Sample/\(item)"), to: directory.appending(path: item))
    }
    let process = Process()
    process.executableURL = binary
    process.arguments = ["init"]
    process.currentDirectoryURL = directory
    let input = Pipe()
    let output = Pipe()
    process.standardInput = input
    process.standardOutput = output
    try process.run()
    // Every project found, then this Mac only.
    input.fileHandleForWriting.write(Data("\n1\n".utf8))
    try input.fileHandleForWriting.close()
    let printed = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    process.waitUntilExit()
    #expect(process.terminationStatus == 0, "\(printed)")
    #expect(printed.contains(" ready"))
    let written = try String(contentsOf: directory.appending(path: "xct.config.json"), encoding: .utf8)
    #expect(
      written == """
        {
          "$schema": "https://raw.githubusercontent.com/isnifer/xct/master/schema/xct.config.schema.json",
          "macs": {
            "mac": {}
          },
          "runs": [
            {
              "name": "sample",
              "scheme": "Sample",
              "devices": ["mac"]
            }
          ]
        }

        """)
  }

  /// `xct watch` reads keys from a pipe as from a terminal: f reruns the failed tests, q quits with 0.
  @Test func watchRerunsTheFailedTestsAndQuitsOnKeys() throws {
    let binary = URL(fileURLWithPath: try #require(ProcessInfo.processInfo.environment["XCT_BINARY"]))
    let process = Process()
    process.executableURL = binary
    process.arguments = ["watch", "--run", "failing"]
    process.currentDirectoryURL = Self.package.appending(path: "Fixtures/Sample")
    process.environment = ProcessInfo.processInfo.environment
      .filter { $0.key != "FORCE_COLOR" && $0.key != "CI" && !CodingAgent.variables.contains($0.key) }
    let input = Pipe()
    let output = Pipe()
    let errors = Pipe()
    process.standardInput = input
    process.standardOutput = output
    process.standardError = errors
    try process.run()
    // Read standard output while xct runs: a pipe nobody reads blocks xct once its buffer is full.
    let printed = Mutex(Data())
    output.fileHandleForReading.readabilityHandler = { handle in
      let data = handle.availableData
      printed.withLock { $0 += data }
    }
    func waitForPrompt() {
      var seen = ""
      while !seen.contains("waiting for file changes") {
        seen += String(decoding: errors.fileHandleForReading.availableData, as: UTF8.self)
      }
    }
    waitForPrompt()
    input.fileHandleForWriting.write(Data("f".utf8))
    waitForPrompt()
    input.fileHandleForWriting.write(Data("q".utf8))
    process.waitUntilExit()
    output.fileHandleForReading.readabilityHandler = nil
    let text = String(decoding: printed.withLock { $0 } + output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    #expect(process.terminationStatus == 0)
    #expect(text.components(separatedBy: " Tests     2 failed").count == 3, "\(text)")
    #expect(text.contains(" Tests     2 failed | 0 passed (2)"))
  }

  @Test func listPrintsIdentifiersOnly() throws {
    let result = try xct(["list", "--run", "sample", "Nested"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output == "SampleTests/Addition/Nested/addsNegative()\n")
  }

  @Test func argumentsAfterTheSeparatorGoToXcodebuild() throws {
    let result = try xct(["--run", "sample", "--", "-only-testing:SampleTests/Addition/addsZero()"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output.contains(" Tests     1 passed (1)"))
  }

  @Test func anUnknownDeviceIsAConfigurationError() throws {
    #expect(try xct(["--run", "sample", "--device", "android"], in: "Sample").status == 78)
  }

  /// XCTest and Swift Testing UI tests of Fixtures/App on an iPhone and an Apple TV simulator, when this Mac has them.
  /// A failed XCUIAutomation query relaunches the test runner; the report still counts every test once. Swift Testing
  /// in a UI test bundle needs Xcode 27.3: older ones alias `Testing` to `_Testing_Unavailable` there.
  @Test(.enabled(if: try xcodeIsAtLeast("27.3") && fitsThisMac(fixture: "App")))
  func uiTestsOfBothFrameworksAreCountedAcrossARunnerRelaunch() throws {
    let passing = try xct(["--run", "ui"], in: "App")
    #expect(passing.status == 0)
    #expect(passing.output.contains(" ✓ ui · iphone · 13 passed | 1 skipped (14)"))
    #expect(passing.output.contains(" ✓ ui · apple-tv · 12 passed | 2 skipped (14)"))
    #expect(passing.output.contains(" Tests     25 passed | 3 skipped (28)"))
    let failing = try xct(["--run", "ui-failing"], in: "App")
    #expect(failing.status == 1)
    #expect(failing.output.contains("FAIL AppUITests/CounterXCTests/testFailsOnPurpose() ui-failing · iphone"))
    #expect(failing.output.contains("FAIL AppUITests/ServerSuiteTests/readsAMissingElement() ui-failing · apple-tv"))
    #expect(failing.output.contains("/ui-failing-iphone/attachments/"))
    #expect(failing.output.contains(".mp4"))
    #expect(failing.output.contains(" × ui-failing · iphone · 4 failed | 9 passed | 1 skipped (14)"))
    #expect(failing.output.contains(" × ui-failing · apple-tv · 4 failed | 8 passed | 2 skipped (14)"))
    #expect(failing.output.contains(" Tests     8 failed | 17 passed | 3 skipped (28)"))
  }

  static func xcodeIsAtLeast(_ version: String) throws -> Bool {
    let installed = String(decoding: try Shell.capture(["xcodebuild", "-version"]), as: UTF8.self)
      .split(separator: "\n")[0].dropFirst("Xcode ".count)
    return installed.compare(version, options: .numeric) != .orderedAscending
  }

  static func fitsThisMac(fixture: String) throws -> Bool {
    try CommandTests().xct(["doctor"], in: fixture).status == 0
  }

  @Test func doctorPassesAConfigurationThatFitsThisMac() throws {
    let result = try xct(["doctor"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output.contains(" ✓ run sample: Sample on mac"))
  }
}
