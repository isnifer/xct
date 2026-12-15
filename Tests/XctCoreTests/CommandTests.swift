import Foundation
import Testing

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

  func xct(_ arguments: [String], in fixture: String, environment: [String: String] = [:]) throws -> Result {
    let binary = URL(fileURLWithPath: try #require(ProcessInfo.processInfo.environment["XCT_BINARY"]))
    let process = Process()
    process.executableURL = binary
    process.arguments = arguments
    process.currentDirectoryURL = Self.package.appending(path: "Fixtures/\(fixture)")
    process.environment = ProcessInfo.processInfo.environment.merging(environment) { $1 }.filter {
      $0.key != "FORCE_COLOR"
    }
    let pipe = Pipe()
    process.standardOutput = pipe
    try process.run()
    let output = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    return Result(status: process.terminationStatus, output: String(decoding: output, as: UTF8.self))
  }

  @Test func passingTestsExitWithZero() throws {
    let result = try xct([], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output.contains(" Tests     7 passed | 2 skipped (9)"))
    #expect(!result.output.contains("\u{1B}["))
  }

  @Test func failingTestsExitWithOneAndShowWhere() throws {
    let result = try xct([], in: "Sample", environment: ["TEST_RUNNER_SAMPLE_FAIL": "1"])
    #expect(result.status == 1)
    #expect(result.output.contains("FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()"))
    #expect(result.output.contains("  ❯ Tests/SampleTests/ArithmeticTests.swift:7"))
    #expect(result.output.contains(" Tests     2 failed | 5 passed | 2 skipped (9)"))
  }

  @Test func aFilterRunsOnlyMatchingTests() throws {
    let result = try xct(["Nested", "--reporter", "verbose"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output.contains(" ✓ SampleTests/Addition/Nested/addsNegative()"))
    #expect(result.output.contains(" Tests     1 passed (1)"))
  }

  @Test func noMatchingTestExitsWithOneUnlessAllowed() throws {
    #expect(try xct(["NoSuchTest"], in: "Sample").status == 1)
    #expect(try xct(["NoSuchTest", "--pass-with-no-tests"], in: "Sample").status == 0)
  }

  @Test func aBrokenBuildExitsWithTwoAndShowsTheError() throws {
    let result = try xct([], in: "Broken")
    #expect(result.status == 2)
    #expect(result.output.contains("BUILD FAILED Broken-Package"))
    #expect(result.output.contains(" × Cannot convert value of type 'String' to specified type 'Int'"))
    #expect(result.output.contains("  ❯ Sources/Broken/Broken.swift:1:26"))
  }

  @Test func theJSONReportIsTheWholeStandardOutput() throws {
    let result = try xct(["--reporter", "json"], in: "Sample", environment: ["TEST_RUNNER_SAMPLE_FAIL": "1"])
    #expect(result.status == 1)
    let document = try #require(
      try JSONSerialization.jsonObject(with: Data(result.output.utf8)) as? [String: Any])
    #expect(document["success"] as? Bool == false)
    let run = try #require((document["runs"] as? [[String: Any]])?.first)
    #expect(run["outcome"] as? String == "failed")
    #expect((run["tests"] as? [Any])?.count == 9)
  }

  @Test func listPrintsIdentifiersOnly() throws {
    let result = try xct(["list", "Nested"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output == "SampleTests/Addition/Nested/addsNegative()\n")
  }

  @Test func argumentsAfterTheSeparatorGoToXcodebuild() throws {
    let result = try xct(["--", "-only-testing:SampleTests/Addition/addsZero()"], in: "Sample")
    #expect(result.status == 0)
    #expect(result.output.contains(" Tests     1 passed (1)"))
  }

  @Test func aBadPlatformIsAConfigurationError() throws {
    #expect(try xct(["--platform", "android"], in: "Sample").status == 78)
  }
}
