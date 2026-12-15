import Foundation
import Testing

@testable import XctCore

private let file = URL(fileURLWithPath: "/work/xct.config.json")

private func parse(_ json: String) -> Result<XctConfig, XctConfig.Problems> {
  XctConfig.parse(Data(json.utf8), file: file)
}

private func problems(_ json: String) -> [String] {
  guard case .failure(let problems) = parse(json) else { return [] }
  return problems.problems.map(\.description)
}

@Suite struct XctConfigTests {
  @Test func devicesAndRunsReadAsTyped() throws {
    let config = try parse(
      """
      {
        "$schema": "https://example.com/schema.json",
        "devices": {
          "mac": { "platform": "macOS" },
          "ipad": { "platform": "iOS", "model": "iPad Pro 11-inch (M4)", "os": "26.2", "simulator": "Team iPad",
                    "settings": { "hardwareKeyboard": false, "passwordAutoFill": false } },
          "living-room": { "platform": "tvOS", "udid": "00008110-0001" }
        },
        "runs": [
          { "name": "unit", "package": "Packages", "devices": ["mac"] },
          { "name": "ui", "project": "App.xcodeproj", "scheme": "AppUITests", "devices": ["ipad", "living-room"],
            "xcodebuildArgs": ["A=1"] }
        ]
      }
      """
    ).get()
    #expect(config.directory.path == "/work")
    #expect(
      config.devices == [
        "mac": Device(name: "mac", platform: .macOS, kind: .mac),
        "ipad": Device(
          name: "ipad", platform: .iOS, kind: .simulator(
            model: "iPad Pro 11-inch (M4)", os: "26.2", simulator: "Team iPad",
            settings: SimulatorSettings(hardwareKeyboard: false, passwordAutoFill: false))),
        "living-room": Device(name: "living-room", platform: .tvOS, kind: .realDevice(udid: "00008110-0001")),
      ])
    #expect(
      config.runs == [
        TestRun(name: "unit", container: .package("Packages"), scheme: nil, devices: ["mac"], xcodebuildArgs: []),
        TestRun(
          name: "ui", container: .project("App.xcodeproj"), scheme: "AppUITests", devices: ["ipad", "living-room"],
          xcodebuildArgs: ["A=1"]),
      ])
  }

  @Test func everyProblemIsNamedWithItsPathAtOnce() {
    #expect(
      problems(
        """
        {
          "devices": {
            "Mac": { "platform": "macos" },
            "both": { "platform": "iOS", "model": "x", "udid": "y" },
            "none": { "platform": "iOS" },
            "mac": { "platform": "macOS", "model": "x" },
            "sim": { "platform": "iOS", "model": "iPhone", "color": "red" },
            "old": { "platform": "iOS", "model": "iPhone", "os": "latest" }
          },
          "runs": [
            { "name": "Unit", "project": "A.xcodeproj", "package": "p", "devices": ["mac", "phone", "mac"] },
            { "name": "ws", "workspace": "A.xcodeproj", "devices": [] },
            { "name": "ws", "devices": ["mac"], "xcodebuildArgs": "A=1" }
          ],
          "extra": 1
        }
        """) == [
          "extra is not a key of the configuration",
          "devices.Mac must be lower case letters, digits and dashes, starting with a letter or a digit",
          "devices.Mac.platform \"macos\" is not a platform: use one of macOS, iOS, tvOS, watchOS, visionOS",
          "devices.both has both model and udid: a simulator takes model, a real device udid",
          "devices.mac.model is not a key of a macOS device: it takes only platform",
          "devices.none needs model for a simulator, e.g. \"iPhone 17 Pro\", or udid for a real device",
          "devices.old.os \"latest\" is not a version like \"26.2\" or \"26\"",
          "devices.sim.color is not a key of a simulator",
          "runs[0].name must be lower case letters, digits and dashes, starting with a letter or a digit",
          "runs[0] takes one of project, workspace and package, not project and package",
          "runs[0].devices[1] \"phone\" is not in devices: Mac, both, mac, none, old, sim",
          "runs[0].devices[2] \"mac\" is listed twice",
          "runs[1].workspace \"A.xcodeproj\" is not an .xcworkspace",
          "runs[1].devices needs at least one name of devices: Mac, both, mac, none, old, sim",
          "runs[2].xcodebuildArgs must be an array of strings",
        ])
  }

  @Test func settingsAreTypedFlags() {
    #expect(
      problems(
        """
        {
          "devices": {
            "tv": { "platform": "tvOS", "model": "Apple TV", "settings": { "passwordAutoFill": false } },
            "phone": { "platform": "iOS", "model": "iPhone", "settings": { "hardwareKeyboard": 0, "keyboard": false } },
            "pad": { "platform": "iOS", "model": "iPad", "settings": [] }
          },
          "runs": [{ "name": "ui", "devices": ["tv"] }]
        }
        """) == [
          "devices.pad.settings must be an object",
          "devices.phone.settings.keyboard is not a simulator setting: use hardwareKeyboard, passwordAutoFill, statusBar",
          "devices.phone.settings.hardwareKeyboard must be true or false",
          "devices.tv.settings.passwordAutoFill exists only on iOS",
        ])
  }

  @Test func theStatusBarTakesWhatSimctlTakes() throws {
    let config = try parse(
      """
      {
        "devices": {
          "phone": { "platform": "iOS", "model": "iPhone", "settings": { "statusBar": {
            "time": "2026-12-14T05:41:00.000Z", "dataNetwork": "wifi", "wifiMode": "active", "wifiBars": 3,
            "batteryState": "charged", "batteryLevel": 100 } } }
        },
        "runs": [{ "name": "ui", "devices": ["phone"] }]
      }
      """
    ).get()
    guard case .simulator(_, _, _, let settings) = config.devices["phone"]?.kind else {
      Issue.record("not a simulator")
      return
    }
    #expect(
      settings.statusBar?.arguments == [
        "--time", "2026-12-14T05:41:00.000Z", "--dataNetwork", "wifi", "--wifiMode", "active", "--wifiBars", "3",
        "--batteryState", "charged", "--batteryLevel", "100",
      ])
    #expect(
      problems(
        """
        {
          "devices": {
            "phone": { "platform": "iOS", "model": "iPhone", "settings": { "statusBar": {
              "dataNetwork": "6g", "wifiBars": 4, "batteryLevel": 50.5, "cellularBars": true, "clock": "9:41" } } },
            "pad": { "platform": "iOS", "model": "iPad", "settings": { "statusBar": {} } },
            "tv": { "platform": "tvOS", "model": "Apple TV", "settings": { "statusBar": { "time": "9:41" } } }
          },
          "runs": [{ "name": "ui", "devices": ["phone", "pad", "tv"] }]
        }
        """) == [
          "devices.pad.settings.statusBar must be an object with at least one override",
          "devices.phone.settings.statusBar.clock is not a status bar override: use batteryLevel, batteryState, cellularBars, cellularMode, dataNetwork, operatorName, time, wifiBars, wifiMode",
          "devices.phone.settings.statusBar.dataNetwork \"6g\" is not one of hide, wifi, 3g, 4g, lte, lte-a, lte+, 5g, 5g+, 5g-uwb, 5g-uc",
          "devices.phone.settings.statusBar.wifiBars must be a whole number from 0 to 3",
          "devices.phone.settings.statusBar.cellularBars must be a whole number from 0 to 4",
          "devices.phone.settings.statusBar.batteryLevel must be a whole number from 0 to 100",
          "devices.tv.settings.statusBar exists only on iOS",
        ])
  }

  @Test func devicesAndRunsAreRequired() {
    #expect(
      problems("{}") == [
        "devices needs at least one device, e.g. \"mac\": { \"platform\": \"macOS\" }",
        "runs needs at least one run, e.g. { \"name\": \"tests\", \"devices\": [\"mac\"] }",
      ])
    #expect(problems("[]") == ["is not a JSON object"])
  }

  @Test func twoRunsCannotShareAName() {
    #expect(
      problems(
        #"{"devices": {"mac": {"platform": "macOS"}}, "runs": [{"name": "a", "devices": ["mac"]}, {"name": "a", "devices": ["mac"]}]}"#
      ) == ["runs[1].name \"a\" names another run too"])
  }

  @Test(arguments: ["a", "ipad-pro-2", "9"]) func namesAreCommandLineFriendly(name: String) {
    #expect(XctConfig.isName(name))
  }

  @Test(arguments: ["", "-a", "iPad", "a_b", "a b"]) func otherNamesAreRefused(name: String) {
    #expect(!XctConfig.isName(name))
  }

  @Test func versionsHaveOneToThreeNumbers() {
    #expect(["26", "26.2", "18.3.1"].allSatisfy(XctConfig.isVersion))
    #expect(!["", "26.", "latest", "1.2.3.4", "２６"].contains(where: XctConfig.isVersion))
  }
}

/// The JSON schema editors read and the parser xct runs describe the same keys.
@Suite struct SchemaTests {
  let schema: [String: Any] = {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .deletingLastPathComponent().appending(path: "schema/xct.config.schema.json")
    return (try? JSONSerialization.jsonObject(with: Data(contentsOf: url))) as? [String: Any] ?? [:]
  }()

  func keys(_ object: Any?) -> Set<String> {
    Set(((object as? [String: Any])?["properties"] as? [String: Any])?.keys.map { $0 } ?? [])
  }

  var definitions: [String: Any] { schema["$defs"] as? [String: Any] ?? [:] }

  @Test func theRootHasTheSameKeys() {
    #expect(keys(schema) == XctConfig.rootKeys)
  }

  @Test func eachKindOfDeviceHasTheSameKeys() {
    let kinds = ((definitions["device"] as? [String: Any])?["oneOf"] as? [Any]) ?? []
    #expect(Set(kinds.map(keys)) == [XctConfig.macKeys, XctConfig.simulatorKeys, XctConfig.realDeviceKeys])
  }

  @Test func simulatorSettingsAreTheSame() {
    let kinds = ((definitions["device"] as? [String: Any])?["oneOf"] as? [[String: Any]]) ?? []
    let simulator = kinds.first { ($0["required"] as? [String])?.contains("model") == true }
    let settings = (simulator?["properties"] as? [String: Any])?["settings"]
    #expect(keys(settings) == SimulatorSettings.keys)
    let statusBar = (settings as? [String: Any]).flatMap { ($0["properties"] as? [String: Any])?["statusBar"] }
    #expect(keys(statusBar) == SimulatorSettings.StatusBar.keys)
    for (key, choices) in SimulatorSettings.StatusBar.choices {
      let property = ((statusBar as? [String: Any])?["properties"] as? [String: Any])?[key] as? [String: Any]
      #expect(property?["enum"] as? [String] == choices, "\(key)")
    }
    for (key, range) in SimulatorSettings.StatusBar.ranges {
      let property = ((statusBar as? [String: Any])?["properties"] as? [String: Any])?[key] as? [String: Any]
      #expect(property?["minimum"] as? Int == range.lowerBound && property?["maximum"] as? Int == range.upperBound, "\(key)")
    }
  }

  @Test func aRunHasTheSameKeys() {
    #expect(keys(definitions["run"]) == XctConfig.runKeys)
  }

  @Test func platformsAreTheSame() {
    let simulated = ((definitions["simulatorPlatform"] as? [String: Any])?["enum"] as? [String]) ?? []
    #expect(Set(simulated + ["macOS"]) == Set(Platform.allCases.map(\.rawValue)))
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
          {"identifier": "rt.iOS-27-2-special", "platform": "iOS", "version": "27.2", "isAvailable": true,
           "supportedDeviceTypes": [{"name": "iPhone Duo", "identifier": "dt.iPhone-Duo"}]},
          {"identifier": "rt.iOS-9-0", "platform": "iOS", "version": "9.0", "isAvailable": false,
           "supportedDeviceTypes": []}
        ],
        "devices": {
          "rt.iOS-27-0": [
            {"udid": "1", "name": "iPhone 18", "state": "Shutdown", "isAvailable": true, "deviceTypeIdentifier": "dt.iPhone-18"},
            {"udid": "2", "name": "Someone's iPad", "state": "Booted", "isAvailable": true, "deviceTypeIdentifier": "dt.iPad-Air"},
            {"udid": "3", "name": "Team iPad", "state": "Booted", "isAvailable": true, "deviceTypeIdentifier": "dt.iPad-Air"}
          ]
        }
      }
      """.utf8))

  @Test func theSimulatorNamedLikeTheModelOnTheNewestRuntimeWithTheModel() throws {
    #expect(
      try catalog.choose(platform: .iOS, model: "iPhone 18", os: "27", simulator: nil)
        == .existing(udid: "1", name: "iPhone 18", runtime: "iOS 27.0", booted: false))
  }

  @Test func simulatorsWithOtherNamesAreNeverTaken() throws {
    #expect(
      try catalog.choose(platform: .iOS, model: "iPad Air", os: nil, simulator: nil)
        == .create(name: "iPad Air", deviceType: "dt.iPad-Air", runtime: "rt.iOS-27-0", runtimeName: "iOS 27.0"))
  }

  @Test func aNamedSimulatorIsFoundOrCreated() throws {
    #expect(
      try catalog.choose(platform: .iOS, model: "iPad Air", os: nil, simulator: "Team iPad")
        == .existing(udid: "3", name: "Team iPad", runtime: "iOS 27.0", booted: true))
    #expect(
      try catalog.choose(platform: .iOS, model: "iPhone 16", os: "18.3", simulator: "Old iPhone")
        == .create(name: "Old iPhone", deviceType: "dt.iPhone-16", runtime: "rt.iOS-18-3", runtimeName: "iOS 18.3.1"))
  }

  @Test func aMissingRuntimeOrModelIsNamed() {
    #expect(throws: XctError.configuration("no tvOS simulator runtime is installed; install one in Xcode > Settings > Components")) {
      try catalog.choose(platform: .tvOS, model: "Apple TV", os: nil, simulator: nil)
    }
    #expect(throws: XctError.configuration("no iOS 9.0 simulator runtime is installed; installed: 18.3.1, 27.0, 27.2")) {
      try catalog.choose(platform: .iOS, model: "iPhone 18", os: "9.0", simulator: nil)
    }
    #expect(throws: XctError.configuration("no iOS 27 runtime has the model \"iPhone 16\"; models: iPad Air, iPhone 18, iPhone Duo")) {
      try catalog.choose(platform: .iOS, model: "iPhone 16", os: "27", simulator: nil)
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
