import Foundation
import Testing

@testable import XctCore

/// Runs a built xct on the fixture packages on the Mac: what a user or an agent sees and the exit status. Each test
/// builds and runs real tests, so they run only when XCT_BINARY names the binary:
/// `swift build && XCT_BINARY="$(swift build --show-bin-path)/xct" swift test`.
@Suite(.enabled(if: ProcessInfo.processInfo.environment["XCT_BINARY"] != nil), .serialized)
struct CommandTests {
  static let package = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent()

  struct Result {
    let status: Int32
    let output: String
  }

  func xct(_ arguments: [String], in fixture: String) throws -> Result {
    let binary = URL(fileURLWithPath: try #require(ProcessInfo.processInfo.environment["XCT_BINARY"]))
    let process = Process()
    process.executableURL = binary
    process.arguments = arguments
    process.currentDirectoryURL = Self.package.appending(path: "Fixtures/\(fixture)")
    process.environment = ProcessInfo.processInfo.environment.filter {
      $0.key != "FORCE_COLOR"
    }
    let pipe = Pipe()
    process.standardOutput = pipe
    try process.run()
    let output = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    return Result(status: process.terminationStatus, output: String(decoding: output, as: UTF8.self))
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
    if try ResultBundle.hasSourceLocations(ResultBundle.schemaVersion()) {
      #expect(result.output.contains("  ❯ Tests/SampleTests/ArithmeticTests.swift:7"))
    }
    #expect(result.output.contains("XCTAssertEqual failed: (\"4\") is not equal to (\"5\") - two and two"))
    #expect(result.output.contains(" Tests     2 failed | "))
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

  @Test func doctorPassesAConfigurationThatFitsThisMac() throws {
    let result = try xct(["doctor"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output.contains(" ✓ run sample: Sample on mac"))
  }
}
