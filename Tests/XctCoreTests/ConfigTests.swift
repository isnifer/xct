import Foundation
import Testing

@testable import XctCore

@Suite struct ConfigFileTests {
  let directory = URL(fileURLWithPath: "/work")

  @Test func runsKeepTheirOrderAndFields() throws {
    let file = try ConfigFile.parse(
      Data(
        """
        {"runs": [
          {"name": "ipad", "project": "App.xcodeproj", "scheme": "AppUITests", "platform": "ios",
           "device": "iPad Pro 11-inch (M4)", "os": "27.0", "simulator": "My iPad", "xcodebuildArgs": ["A=1"]},
          {"name": "mac", "directory": "Packages"}
        ]}
        """.utf8), directory: directory)
    #expect(
      file.runs == [
        RunConfig(
          name: "ipad", project: "App.xcodeproj", scheme: "AppUITests", platform: .iOS, device: "iPad Pro 11-inch (M4)",
          os: "27.0", simulator: "My iPad", xcodebuildArgs: ["A=1"]),
        RunConfig(name: "mac", directory: "Packages"),
      ])
  }

  @Test(arguments: [
    (#"{"runs": [{"name": "a", "sheme": "X"}]}"#, "xct.json: runs[0] has an unknown key \"sheme\""),
    (#"{"runs": [{"scheme": "X"}]}"#, "xct.json: runs[0] needs a \"name\""),
    (#"{"runs": [{"name": "a"}, {"name": "a"}]}"#, "xct.json has two runs named \"a\""),
    (#"{"runs": [{"name": "a", "platform": "android"}]}"#, "unknown platform android; use one of macOS, iOS, tvOS, watchOS, visionOS"),
    (#"{"runs": []}"#, "xct.json must be an object with a non-empty array \"runs\""),
    (#"{"runs": [{"name": "a", "xcodebuildArgs": "A=1"}]}"#, "xct.json: runs[0].xcodebuildArgs must be an array of strings"),
  ])
  func mistakesAreNamed(json: String, message: String) {
    #expect(throws: XctError.configuration(message)) { try ConfigFile.parse(Data(json.utf8), directory: directory) }
  }

  @Test func theCommandLineWinsFieldByFieldAndAddsXcodebuildArguments() {
    let file = RunConfig(name: "a", scheme: "S", platform: .iOS, os: "18.3", xcodebuildArgs: ["A=1"])
    let options = RunConfig(os: "27.0", xcodebuildArgs: ["B=2"])
    #expect(
      file.overridden(by: options)
        == RunConfig(name: "a", scheme: "S", platform: .iOS, os: "27.0", xcodebuildArgs: ["A=1", "B=2"]))
  }
}

@Suite struct SimulatorChoiceTests {
  let catalog = try! JSONDecoder().decode(
    SimulatorCatalog.self,
    from: Data(
      """
      {
        "runtimes": [
          {"identifier": "rt.iOS-18-3", "platform": "iOS", "version": "18.3.1", "isAvailable": true,
           "supportedDeviceTypes": [{"name": "iPhone 16", "identifier": "dt.iPhone-16"}]},
          {"identifier": "rt.iOS-27-0", "platform": "iOS", "version": "27.0", "isAvailable": true,
           "supportedDeviceTypes": [{"name": "iPhone 18", "identifier": "dt.iPhone-18"},
                                    {"name": "iPad Air", "identifier": "dt.iPad-Air"}]},
          {"identifier": "rt.iOS-9-0", "platform": "iOS", "version": "9.0", "isAvailable": false,
           "supportedDeviceTypes": []}
        ],
        "devices": {
          "rt.iOS-27-0": [
            {"udid": "1", "name": "iPhone 18", "state": "Shutdown", "isAvailable": true, "deviceTypeIdentifier": "dt.iPhone-18"},
            {"udid": "2", "name": "Mine", "state": "Booted", "isAvailable": true, "deviceTypeIdentifier": "dt.iPad-Air"},
            {"udid": "3", "name": "Broken", "state": "Shutdown", "isAvailable": false, "deviceTypeIdentifier": "dt.iPhone-18"}
          ],
          "rt.iOS-18-3": []
        }
      }
      """.utf8))

  @Test func aBootedSimulatorOfTheNewestRuntimeComesFirst() throws {
    #expect(
      try catalog.choose(platform: .iOS, device: nil, os: nil, simulator: nil)
        == .existing(udid: "2", name: "Mine", runtime: "iOS 27.0", booted: true))
  }

  @Test func aDeviceTypePicksItsSimulatorOrCreatesOne() throws {
    #expect(
      try catalog.choose(platform: .iOS, device: "iPhone 18", os: nil, simulator: nil)
        == .existing(udid: "1", name: "iPhone 18", runtime: "iOS 27.0", booted: false))
    #expect(
      try catalog.choose(platform: .iOS, device: "iPhone 16", os: "18.3", simulator: nil)
        == .create(name: "iPhone 16", deviceType: "dt.iPhone-16", runtime: "rt.iOS-18-3", runtimeName: "iOS 18.3.1"))
  }

  @Test func aNamedSimulatorIsFoundOrCreatedFromItsDeviceType() throws {
    #expect(
      try catalog.choose(platform: .iOS, device: nil, os: "27", simulator: "Mine")
        == .existing(udid: "2", name: "Mine", runtime: "iOS 27.0", booted: true))
    #expect(
      try catalog.choose(platform: .iOS, device: "iPad Air", os: nil, simulator: "Team iPad")
        == .create(name: "Team iPad", deviceType: "dt.iPad-Air", runtime: "rt.iOS-27-0", runtimeName: "iOS 27.0"))
    #expect(throws: XctError.self) { try catalog.choose(platform: .iOS, device: nil, os: nil, simulator: "Team iPad") }
  }

  @Test func aMissingRuntimeOrDeviceTypeIsNamed() {
    #expect(throws: XctError.configuration("no tvOS  simulator runtime is installed; install one in Xcode > Settings > Components")) {
      try catalog.choose(platform: .tvOS, device: nil, os: nil, simulator: nil)
    }
    #expect(throws: XctError.configuration("no iOS 9.0 simulator runtime is installed; installed: 18.3.1, 27.0")) {
      try catalog.choose(platform: .iOS, device: nil, os: "9.0", simulator: nil)
    }
    #expect(throws: XctError.configuration("iOS 27.0 has no device type \"iPhone 16\"; it has: iPhone 18, iPad Air")) {
      try catalog.choose(platform: .iOS, device: "iPhone 16", os: nil, simulator: nil)
    }
  }
}

@Suite struct ReportingTests {
  @Test(arguments: [(0.0004, "0ms"), (0.42, "420ms"), (1.456, "1.46s"), (59.9, "59.90s"), (73.4, "1m 13s")])
  func durationsReadLikeVitest(seconds: Double, text: String) {
    #expect(formatDuration(seconds) == text)
  }

  @Test func colorsFollowNoColorAndForceColor() {
    #expect(Style.detect(environment: ["NO_COLOR": "1"]).colors == false)
    #expect(Style.detect(environment: ["FORCE_COLOR": "1", "NO_COLOR": "1"]).colors == true)
    #expect(Style.detect(environment: ["TERM": "dumb"]).colors == false)
  }

  @Test func theWorstOutcomeDecidesTheExitStatus() {
    #expect([RunOutcome.passed, .failed, .noTests, .buildFailed, .interrupted].map(\.exitCode) == [0, 1, 1, 2, 130])
  }

  @Test func buildOutputDoesNotTriggerTheWatcher() {
    #expect(FileWatcher.isIgnored("/work/.build/debug/x.o"))
    #expect(FileWatcher.isIgnored("/work/App.xcodeproj/xcuserdata/me.xcuserdatad/x.plist"))
    #expect(FileWatcher.isIgnored("/work/build/apple/test.log"))
    #expect(!FileWatcher.isIgnored("/work/Sources/App/View.swift"))
  }

  @Test func theTextReportShowsFailuresWithTheirSourceRelativeToTheDirectory() {
    var lines: [String] = []
    let reporter = TextReporter(style: Style(colors: false), verbose: false, directory: "/work") { lines.append($0) }
    let failed = TestResult(
      id: "T/S/b()", target: "T", suite: "S", name: "b()", status: .failed, duration: 0.5,
      issues: [Issue(message: "boom", file: "/work/Tests/S.swift", line: 3)])
    let passed = TestResult(id: "T/S/a()", target: "T", suite: "S", name: "a()", status: .passed, duration: 0.25, issues: [])
    reporter.testFinished(passed)
    reporter.testFinished(failed)
    reporter.suiteFinished(target: "T", suite: "S")
    reporter.runFinished(
      RunReport(
        name: "S", scheme: "S", destination: "macOS", outcome: .failed, buildDuration: 1, testDuration: 2,
        tests: [passed, failed], errors: [], logPath: "/logs/test.log", resultBundlePath: nil))
    #expect(
      lines == [
        " × T/S (2 tests | 1 failed) 750ms",
        "   × b() 500ms",
        "\n⎯⎯⎯ Failed Tests 1 ⎯⎯⎯",
        "\nFAIL T/S/b()",
        "boom\n  ❯ Tests/S.swift:3",
        "\n log: /logs/test.log",
        "",
        " Tests     1 failed | 1 passed (2)",
        " Duration  3.00s (build 1.00s, tests 2.00s)",
      ])
  }
}
