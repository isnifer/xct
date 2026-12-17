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
  @Test func simulatorsPhysicalDevicesAndRunsReadAsTyped() throws {
    let config = try parse(
      """
      {
        "$schema": "https://example.com/schema.json",
        "macs": { "mac": {} },
        "simulators": {
          "ipad": { "platform": "iOS", "model": "iPad Pro 11-inch (M4)", "os": "26.2", "simulator": "Team iPad",
                    "settings": { "hardwareKeyboard": false, "passwordAutoFill": false } }
        },
        "physicalDevices": {
          "living-room": { "platform": "tvOS", "udid": "00008110-0001" }
        },
        "runs": [
          { "name": "unit", "package": "Packages", "devices": ["mac"] },
          { "name": "ui", "project": "App.xcodeproj", "scheme": "AppUITests", "devices": ["ipad", "living-room"],
            "xcodebuildArgs": ["A=1"], "testEnvironment": { "SNAPSHOT_TESTING_RECORD": "all" } }
        ]
      }
      """
    ).get()
    #expect(config.directory.path == "/work")
    #expect(
      config.devices == [
        "mac": Device(name: "mac", platform: .macOS, kind: .mac),
        "ipad": Device(
          name: "ipad", platform: .iOS,
          kind: .simulator(
            model: "iPad Pro 11-inch (M4)", os: "26.2", simulator: "Team iPad",
            settings: SimulatorSettings(hardwareKeyboard: false, passwordAutoFill: false))),
        "living-room": Device(name: "living-room", platform: .tvOS, kind: .physical(udid: "00008110-0001")),
      ])
    #expect(
      config.runs == [
        TestRun(name: "unit", container: .package("Packages"), scheme: nil, devices: ["mac"], xcodebuildArgs: [],
          testEnvironment: [:]),
        TestRun(
          name: "ui", container: .project("App.xcodeproj"), scheme: "AppUITests", devices: ["ipad", "living-room"],
          xcodebuildArgs: ["A=1"], testEnvironment: ["SNAPSHOT_TESTING_RECORD": "all"]),
      ])
  }

  @Test func everyProblemIsNamedWithItsPathAtOnce() {
    #expect(
      problems(
        """
        {
          "macs": { "mac": {}, "desk": { "platform": "macOS" } },
          "simulators": {
            "Pad": { "platform": "iOS", "model": "iPad" },
            "mac": { "platform": "iOS", "model": "x" },
            "none": { "platform": "iOS" },
            "laptop": { "platform": "macOS", "model": "x" },
            "sim": { "platform": "iOS", "model": "iPhone", "color": "red" },
            "old": { "platform": "iOS", "model": "iPhone", "os": "latest" },
            "tv": { "platform": "tvOS", "model": "Apple TV" }
          },
          "physicalDevices": {
            "tv": { "platform": "tvOS", "udid": "1" },
            "phone": { "platform": "iOS", "model": "iPhone" },
            "nameless": { "platform": "iOS" }
          },
          "runs": [
            { "name": "Unit", "project": "A.xcodeproj", "package": "p", "devices": ["mac", "watch", "mac"] },
            { "name": "ws", "workspace": "A.xcodeproj", "devices": [] },
            { "name": "ws", "devices": ["mac"], "xcodebuildArgs": "A=1" },
            { "name": "env", "devices": ["mac"], "testEnvironment": { "1A": "x" } },
            { "name": "env2", "devices": ["mac"], "testEnvironment": { "A": 1 } },
            { "name": "slow", "devices": ["mac"], "slowTestThreshold": 0, "retry": -1, "workers": 0 },
            { "name": "cov", "devices": ["mac"], "coverage": { "enabled": 1, "lines": 120, "targets": [], "branches": 5 } }
          ],
          "extra": 1
        }
        """) == [
          "extra is not a key of the configuration",
          "macs.desk must be {}: this Mac takes no keys",
          "simulators.Pad must be lower case letters, digits and dashes, starting with a letter or a digit",
          "simulators.laptop.platform \"macOS\" is not a platform of a simulator: use one of iOS, tvOS, watchOS, visionOS",
          "simulators.mac \"mac\" names another device too",
          "simulators.none.model is required: the device type, e.g. \"iPhone 17 Pro\"",
          "simulators.old.os \"latest\" is not a version like \"26.2\" or \"26\"",
          "simulators.sim.color is not a key of a simulator",
          "physicalDevices.nameless.udid is required: the identifier `xcrun devicectl list devices` shows",
          "physicalDevices.phone.model is not a key of a physical device",
          "physicalDevices.tv \"tv\" names another device too",
          "runs[0].name must be lower case letters, digits and dashes, starting with a letter or a digit",
          "runs[0] takes one of project, workspace and package, not project and package",
          "runs[0].devices[1] \"watch\" is not a device of macs, simulators or physicalDevices: Pad, desk, laptop, mac, nameless, none, old, phone, sim, tv",
          "runs[0].devices[2] \"mac\" is listed twice",
          "runs[1].workspace \"A.xcodeproj\" is not an .xcworkspace",
          "runs[1].devices needs at least one of Pad, desk, laptop, mac, nameless, none, old, phone, sim, tv",
          "runs[2].xcodebuildArgs must be an array of strings",
          "runs[3].testEnvironment.1A is not a variable name: letters, digits and underscores, not starting with a digit",
          "runs[4].testEnvironment must be an object of strings",
          "runs[5].slowTestThreshold must be a whole number of milliseconds above 0",
          "runs[5].retry must be a whole number of attempts, 0 or more",
          "runs[5].workers must be a whole number of simulators, 1 or more",
          "runs[6].coverage.branches is not a coverage option: use enabled, lines, targets",
          "runs[6].coverage.enabled must be true or false",
          "runs[6].coverage.lines must be a percent from 0 to 100",
          "runs[6].coverage.targets must be a non-empty array of target names",
        ])
  }

  @Test func settingsAreTypedFlags() {
    #expect(
      problems(
        """
        {
          "simulators": {
            "tv": { "platform": "tvOS", "model": "Apple TV", "settings": { "passwordAutoFill": false, "appearance": "dark" } },
            "dark": { "platform": "iOS", "model": "iPhone", "settings": { "appearance": "dim", "contentSize": "huge", "increaseContrast": "yes" } },
            "phone": { "platform": "iOS", "model": "iPhone", "settings": { "hardwareKeyboard": 0, "keyboard": false } },
            "pad": { "platform": "iOS", "model": "iPad", "settings": [] }
          },
          "runs": [{ "name": "ui", "devices": ["tv"] }]
        }
        """) == [
          "simulators.dark.settings.appearance must be one of light, dark",
          "simulators.dark.settings.increaseContrast must be true or false",
          "simulators.dark.settings.contentSize must be one of extra-small, small, medium, large, extra-large, extra-extra-large, extra-extra-extra-large, accessibility-medium, accessibility-large, accessibility-extra-large, accessibility-extra-extra-large, accessibility-extra-extra-extra-large",
          "simulators.pad.settings must be an object",
          "simulators.phone.settings.keyboard is not a simulator setting: use appearance, contentSize, hardwareKeyboard, increaseContrast, passwordAutoFill, reduceMotion, statusBar",
          "simulators.phone.settings.hardwareKeyboard must be true or false",
          "simulators.tv.settings.appearance exists only on iOS",
          "simulators.tv.settings.passwordAutoFill exists only on iOS",
        ])
  }

  @Test func theStatusBarTakesWhatSimctlTakes() throws {
    let config = try parse(
      """
      {
        "simulators": {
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
          "simulators": {
            "phone": { "platform": "iOS", "model": "iPhone", "settings": { "statusBar": {
              "dataNetwork": "6g", "wifiBars": 4, "batteryLevel": 50.5, "cellularBars": true, "clock": "9:41" } } },
            "pad": { "platform": "iOS", "model": "iPad", "settings": { "statusBar": {} } },
            "tv": { "platform": "tvOS", "model": "Apple TV", "settings": { "statusBar": { "time": "9:41" } } }
          },
          "runs": [{ "name": "ui", "devices": ["phone", "pad", "tv"] }]
        }
        """) == [
          "simulators.pad.settings.statusBar must be an object with at least one override",
          "simulators.phone.settings.statusBar.clock is not a status bar override: use batteryLevel, batteryState, cellularBars, cellularMode, dataNetwork, operatorName, time, wifiBars, wifiMode",
          "simulators.phone.settings.statusBar.dataNetwork \"6g\" is not one of hide, wifi, 3g, 4g, lte, lte-a, lte+, 5g, 5g+, 5g-uwb, 5g-uc",
          "simulators.phone.settings.statusBar.wifiBars must be a whole number from 0 to 3",
          "simulators.phone.settings.statusBar.cellularBars must be a whole number from 0 to 4",
          "simulators.phone.settings.statusBar.batteryLevel must be a whole number from 0 to 100",
          "simulators.tv.settings.statusBar exists only on iOS",
        ])
  }

  @Test func theStatusBarTimeIsTextOrADateSimctlTakes() {
    #expect(
      ["9:41", "Mon 9:41", "2026-12-14T05:41:00.000Z", "2026-12-14T09:41:00.000+04:00"]
        .allSatisfy(SimulatorSettings.StatusBar.isTime))
    #expect(
      !["2026-12-14T05:41:00Z", "2026-12-14T09:41:00+04:00", "2026-12-14", "2026-13-14T05:41:00.000Z"]
        .contains(where: SimulatorSettings.StatusBar.isTime))
  }

  @Test func runsAreRequiredAndEveryDeviceIsDeclared() {
    #expect(problems("{}") == ["runs needs at least one run, e.g. { \"name\": \"tests\", \"devices\": [\"mac\"] }"])
    #expect(problems("[]") == ["is not a JSON object"])
    #expect(
      problems(#"{"runs": [{"name": "unit", "devices": ["mac"]}]}"#)
        == ["runs[0].devices[0] \"mac\" is not a device of macs, simulators or physicalDevices: "])
  }

  @Test func twoRunsCannotShareAName() {
    #expect(
      problems(#"{"macs": {"mac": {}}, "runs": [{"name": "a", "devices": ["mac"]}, {"name": "a", "devices": ["mac"]}]}"#)
        == ["runs[1].name \"a\" names another run too"])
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

@Suite struct StepTests {
  let config = try! parse(
    """
    {
      "macs": { "mac": {} },
      "simulators": { "ipad": { "platform": "iOS", "model": "iPad" }, "tv": { "platform": "tvOS", "model": "Apple TV" } },
      "physicalDevices": { "living-room": { "platform": "tvOS", "udid": "1" } },
      "runs": [
        { "name": "unit", "devices": ["mac", "ipad"] },
        { "name": "tv", "devices": ["tv", "living-room"] },
        { "name": "device", "devices": ["living-room"] }
      ]
    }
    """
  ).get()

  func names(_ steps: [(run: TestRun, device: Device)]) -> [String] { steps.map { "\($0.run.name) · \($0.device.name)" } }

  @Test func bareXctNeverTestsOnAPhysicalDevice() throws {
    #expect(names(try config.steps(runs: [], devices: [], physical: false)) == ["unit · mac", "unit · ipad", "tv · tv"])
  }

  @Test func physicalAddsThePhysicalDevicesOfTheChosenRuns() throws {
    #expect(
      names(try config.steps(runs: ["tv"], devices: [], physical: true)) == ["tv · tv", "tv · living-room"])
  }

  @Test func aNamedDeviceIsExactlyTheDevice() throws {
    #expect(
      names(try config.steps(runs: [], devices: ["living-room"], physical: false))
        == ["tv · living-room", "device · living-room"])
  }

  @Test func aRunOnlyOnPhysicalDevicesSaysHowToReachThem() {
    #expect(
      throws: XctError.configuration(
        "the chosen runs test only on physical devices: name them with --device, or add --physical")
    ) { try config.steps(runs: ["device"], devices: [], physical: false) }
  }

  @Test func unknownNamesAreRefusedWithTheKnownOnes() {
    #expect(throws: XctError.configuration("no run \"ui\"; runs: unit, tv, device")) {
      try config.steps(runs: ["ui"], devices: [], physical: false)
    }
    #expect(throws: XctError.configuration("no device \"phone\"; devices: ipad, living-room, mac, tv")) {
      try config.steps(runs: [], devices: ["phone"], physical: false)
    }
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

  @Test func simulatorsAndPhysicalDevicesHaveTheSameKeys() {
    #expect((definitions["mac"] as? [String: Any])?["additionalProperties"] as? Bool == false)
    #expect(keys(definitions["simulator"]) == XctConfig.simulatorKeys)
    #expect(keys(definitions["physicalDevice"]) == XctConfig.physicalDeviceKeys)
  }

  @Test func iOSOnlySettingsAreTheSame() {
    let then = (definitions["simulator"] as? [String: Any])?["then"] as? [String: Any]
    let settings = (then?["properties"] as? [String: Any])?["settings"] as? [String: Any]
    let refused = (settings?["allOf"] as? [[String: Any]])?.compactMap {
      (($0["not"] as? [String: Any])?["required"] as? [String])?.first
    }
    #expect(Set(refused ?? []) == SimulatorSettings.iOSOnly)
  }

  @Test func simulatorSettingsAreTheSame() {
    let settings = (definitions["simulator"] as? [String: Any]).flatMap { ($0["properties"] as? [String: Any])?["settings"] }
    #expect(keys(settings) == SimulatorSettings.keys)
    for (key, choices) in SimulatorSettings.choices {
      let property = ((settings as? [String: Any])?["properties"] as? [String: Any])?[key] as? [String: Any]
      #expect(property?["enum"] as? [String] == choices, "\(key)")
    }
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

  /// The known models and versions are suggestions `mise run schema:suggestions` fills from Xcode.
  @Test func suggestionsAreSortedUniqueAndValid() throws {
    let properties = (definitions["simulator"] as? [String: Any])?["properties"] as? [String: Any]
    func suggestions(_ key: String) -> [String] {
      (((properties?[key] as? [String: Any])?["anyOf"] as? [[String: Any]])?.first?["enum"] as? [String]) ?? []
    }
    let models = suggestions("model")
    #expect(!models.isEmpty)
    #expect(models == Set(models).sorted())
    let versions = suggestions("os")
    #expect(!versions.isEmpty)
    #expect(versions == Set(versions).sorted { $0.compare($1, options: .numeric) == .orderedAscending })
    #expect(versions.allSatisfy(XctConfig.isVersion))
  }

  @Test func aRunHasTheSameKeys() {
    #expect(keys(definitions["run"]) == XctConfig.runKeys)
  }

  @Test func platformsAreTheSame() {
    let platforms = (definitions["devicePlatform"] as? [String: Any])?["enum"] as? [String] ?? []
    #expect(platforms == XctConfig.devicePlatforms.map(\.rawValue))
  }
}

@Suite struct LockTests {
  @Test func aProcessTakesItsOwnLockAgain() {
    let key = "test \(UUID())"
    #expect(!Locks.holds(key))
    #expect(Locks.acquire(key))
    #expect(Locks.holds(key))
    #expect(Locks.acquire(key))
  }

  @Test func aSimulatorIsLeftBehindFromTakenUntilShutDown() {
    let udid = "test-\(UUID())"
    #expect(!Locks.isLeftBehind(udid))
    Locks.markTaken(udid)
    #expect(Locks.isLeftBehind(udid))
    Locks.unmarkTaken(udid)
    #expect(!Locks.isLeftBehind(udid))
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

  @Test func theBootedSimulatorsOfADeviceAreItsOwnAndItsCopies() throws {
    #expect(
      try catalog.booted(platform: .iOS, model: "iPad Air", os: nil, simulator: "Team iPad").map(\.udid) == ["3"])
    #expect(try catalog.booted(platform: .iOS, model: "iPhone 18", os: "27", simulator: nil).isEmpty)
  }

  @Test func aCopyCarriesItsNumberAfterTheName() throws {
    #expect(
      try catalog.choose(platform: .iOS, model: "iPad Air", os: nil, simulator: "Team iPad", copy: 2)
        == .create(name: "Team iPad 2", deviceType: "dt.iPad-Air", runtime: "rt.iOS-27-0", runtimeName: "iOS 27.0"))
  }

  @Test func aMissingRuntimeOrModelIsNamed() {
    #expect(throws: XctError.configuration("no tvOS simulator runtime is installed; install one with xcodebuild -downloadPlatform tvOS")) {
      try catalog.choose(platform: .tvOS, model: "Apple TV", os: nil, simulator: nil)
    }
    #expect(throws: XctError.configuration("no iOS 9.0 simulator runtime is installed; installed: 18.3.1, 27.0, 27.2; install it with xcodebuild -downloadPlatform iOS -buildVersion 9.0, or set os to an installed one")) {
      try catalog.choose(platform: .iOS, model: "iPhone 18", os: "9.0", simulator: nil)
    }
    #expect(throws: XctError.configuration("no iOS 27 runtime has the model \"iPhone 16\"; set model to one of: iPad Air, iPhone 18, iPhone Duo")) {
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

  @Test func aDeviceTestingNextToOthersTagsItsLinesAndEndsItsRunInOneLine() {
    var lines: [String] = []
    let reporter = TextReporter(style: Style(colors: false), verbose: false, tag: "ipad") { lines.append($0) }
    let passed = TestResult(id: "T/S/a()", target: "T", suite: "S", name: "a()", status: .passed, duration: 0.1, issues: [])
    reporter.runStarted(name: "ui", scheme: "App", destination: "ipad · iOS 27.0", slowTestThreshold: 0.3)
    reporter.building()
    reporter.testFinished(passed)
    reporter.suiteFinished(target: "T", suite: "S")
    reporter.runFinished(
      RunReport(
        name: "ui · ipad", scheme: "App", destination: "ipad · iOS 27.0", outcome: .passed, buildDuration: 1,
        testDuration: 2, tests: [passed], errors: [], logPath: "/logs/test.log", resultBundlePath: nil))
    #expect(
      lines == [
        "\nRUN ui · App · ipad · iOS 27.0",
        " ipad building for testing…",
        " ✓ ipad T/S (1 test) 100ms",
        " ✓ ui · ipad · 1 passed (1) 3.00s",
      ])
  }

  /// Like vitest's one summary over all its workers: what failed on every device, a line per run, then the counts of
  /// all runs and the time of the device that took longest.
  @Test func runsOnSeveralDevicesEndInOneReport() {
    var lines: [String] = []
    let reporter = TextReporter(style: Style(colors: false), verbose: false, directory: "/work") { lines.append($0) }
    let passed = TestResult(id: "T/S/a()", target: "T", suite: "S", name: "a()", status: .passed, duration: 1, issues: [])
    let failed = TestResult(
      id: "T/S/b()", target: "T", suite: "S", name: "b()", status: .failed, duration: 1, issues: [Issue(message: "boom")])
    reporter.finished([
      RunReport(
        name: "ui · ipad", scheme: "App", destination: "ipad · iOS 27.0", outcome: .failed, buildDuration: 10,
        testDuration: 50, tests: [passed, failed], errors: [], logPath: "/logs/ipad.log", resultBundlePath: nil),
      RunReport(
        name: "ui · tv", scheme: "App", destination: "tv · tvOS 27.0", outcome: .passed, buildDuration: 5,
        testDuration: 20, tests: [passed], errors: [], logPath: "/logs/tv.log", resultBundlePath: nil),
      RunReport(
        name: "unit · tv", scheme: "App", destination: "tv · tvOS 27.0", outcome: .passed, buildDuration: 5,
        testDuration: 40, tests: [passed], errors: [], logPath: "/logs/tv-unit.log", resultBundlePath: nil),
    ])
    #expect(
      lines == [
        [
          "\n⎯⎯⎯ Failed Tests 1 ⎯⎯⎯",
          "\nFAIL T/S/b() ui · ipad",
          "boom",
          "\n log: /logs/ipad.log",
          "",
          " × ui · ipad · 1 failed | 1 passed (2) 1m 0s",
          " ✓ ui · tv · 1 passed (1) 25.00s",
          " ✓ unit · tv · 1 passed (1) 45.00s",
          "",
          " Tests     1 failed | 3 passed (4)",
          " Duration  1m 10s",
        ].joined(separator: "\n")
      ])
  }


  @Test func theTextReportShowsFailuresWithTheirSourceRelativeToTheDirectory() {
    var lines: [String] = []
    let reporter = TextReporter(style: Style(colors: false), verbose: false, directory: "/work") { lines.append($0) }
    let failed = TestResult(
      id: "T/S/b()", target: "T", suite: "S", name: "b()", status: .failed, duration: 0.5,
      issues: [Issue(message: "boom", file: "/work/Tests/S.swift", line: 3)])
    let passed = TestResult(id: "T/S/a()", target: "T", suite: "S", name: "a()", status: .passed, duration: 0.25, issues: [])
    let slow = TestResult(id: "T/S/c()", target: "T", suite: "S", name: "c()", status: .passed, duration: 0.4, issues: [])
    reporter.runStarted(name: "S", scheme: "S", destination: "macOS", slowTestThreshold: 0.3)
    lines = []
    reporter.testFinished(passed)
    reporter.testFinished(slow)
    reporter.testFinished(failed)
    reporter.suiteFinished(target: "T", suite: "S")
    reporter.runFinished(
      RunReport(
        name: "S", scheme: "S", destination: "macOS", outcome: .failed, buildDuration: 1, testDuration: 2,
        tests: [passed, slow, failed], errors: [], logPath: "/logs/test.log", resultBundlePath: nil))
    // A suite and a report are each one write, so the lines of devices testing at once never cut into them.
    #expect(
      lines == [
        [
          " × T/S (3 tests | 1 failed) 1.15s",
          "   ✓ c() 400ms",
          "   × b() 500ms",
        ].joined(separator: "\n"),
        [
          "\n⎯⎯⎯ Failed Tests 1 ⎯⎯⎯",
          "\nFAIL T/S/b()",
          "boom\n  ❯ Tests/S.swift:3",
          "\n log: /logs/test.log",
          "",
          " Tests     1 failed | 2 passed (3)",
          " Duration  3.00s (build 1.00s, tests 2.00s)",
        ].joined(separator: "\n"),
      ])
  }
}

@Suite struct MachineReportTests {
  let failed = TestResult(
    id: "T/S/b()", target: "T", suite: "S", name: "b()", status: .failed, duration: 0.5,
    issues: [Issue(message: "a < b, 100%\nsecond line", file: "/work/Tests/S.swift", line: 3, column: 7, hint: "do x")])
  let skipped = TestResult(id: "T/S/c()", target: "T", suite: "S", name: "c()", status: .skipped, duration: 0, issues: [])
  var report: RunReport {
    RunReport(
      name: "unit · mac", scheme: "S", destination: "macOS", outcome: .failed, buildDuration: 1, testDuration: 2,
      tests: [failed, skipped], errors: [Issue(message: "xcodebuild exited with 65")], logPath: "", resultBundlePath: nil)
  }

  @Test func gitHubAnnotationsPointAtTheLine() {
    var lines: [String] = []
    GitHubActionsReporter(workspace: "/work") { lines.append($0) }.runFinished(report)
    #expect(
      lines == [
        "::error file=Tests/S.swift,line=3,col=7,title=T/S/b()::a < b, 100%25%0Asecond line%0A%0Ahint: do x",
        "::error title=unit · mac::xcodebuild exited with 65",
      ])
  }

  @Test func junitIsWellFormedAndCountsEveryCase() throws {
    var output = ""
    JUnitReporter { output = $0 }.finished([report])
    #expect(output.contains(#"<testsuites name="xct" tests="2" failures="1" errors="1" skipped="1" time="2.000">"#))
    #expect(output.contains(#"<testcase classname="T.S" name="b()" time="0.500">"#))
    #expect(output.contains(#"<failure message="a &lt; b, 100%">a &lt; b, 100%"#))
    #expect(output.contains("<skipped/>"))
    #expect(XMLParser(data: Data(output.utf8)).parse())
  }

  @Test func anAgentIsDetectedTheWayVitestDetectsIt() {
    #expect(CodingAgent.isDetected(in: ["CLAUDECODE": "1"], standardOutputIsTerminal: true))
    #expect(CodingAgent.isDetected(in: ["AI_AGENT": "mine"], standardOutputIsTerminal: true))
    #expect(CodingAgent.isDetected(in: ["PATH": "/Users/me/.pi/agent/bin:/usr/bin"], standardOutputIsTerminal: true))
    #expect(CodingAgent.isDetected(in: ["TERM_PROGRAM": "kiro"], standardOutputIsTerminal: false))
    #expect(!CodingAgent.isDetected(in: ["TERM_PROGRAM": "kiro"], standardOutputIsTerminal: true))
    #expect(!CodingAgent.isDetected(in: ["CLAUDECODE": "", "PATH": "/usr/bin"], standardOutputIsTerminal: false))
  }

  @Test func theMinimalReportShowsOnlyFailuresCountsAndTheRerun() {
    var lines: [String] = []
    let reporter = TextReporter(style: Style(colors: false), verbose: false, minimal: true, directory: "/work") {
      lines.append($0)
    }
    let failed = TestResult(
      id: "T/S/b()", target: "T", suite: "S", name: "b()", status: .failed, duration: 0.5,
      issues: [Issue(message: "boom", file: "/work/Tests/S.swift", line: 3)])
    let passed = TestResult(id: "T/S/a()", target: "T", suite: "S", name: "a()", status: .passed, duration: 0.25, issues: [])
    reporter.runStarted(name: "S", scheme: "S", destination: "macOS", slowTestThreshold: 0.3)
    reporter.building()
    reporter.testFinished(passed)
    reporter.testFinished(failed)
    reporter.suiteFinished(target: "T", suite: "S")
    reporter.runFinished(
      RunReport(
        name: "S", scheme: "S", destination: "macOS", outcome: .failed, buildDuration: 1, testDuration: 2,
        tests: [passed, failed], errors: [], logPath: "/logs/test.log", resultBundlePath: nil))
    #expect(
      lines == [
        [
          "\n⎯⎯⎯ Failed Tests 1 ⎯⎯⎯",
          "\nFAIL T/S/b()",
          "boom\n  ❯ Tests/S.swift:3",
          "\n log: /logs/test.log",
          " rerun: xct --last-failed",
          "",
          " Tests     1 failed | 1 passed (2)",
        ].joined(separator: "\n")
      ])
  }

  @Test func lastFailedKeepsEarlierFailuresOfTestsThatDidNotRun() throws {
    let file = FileManager.default.temporaryDirectory.appending(path: "xct-last-failed-\(UUID()).json")
    defer { try? FileManager.default.removeItem(at: file) }
    func test(_ id: String, _ status: TestStatus) -> TestResult {
      TestResult(id: id, target: "T", suite: "S", name: id, status: status, duration: 0, issues: [])
    }
    LastFailed.save([test("a", .failed), test("b", .failed), test("c", .passed)], of: file)
    LastFailed.save([test("a", .passed), test("c", .failed)], of: file)
    #expect(LastFailed.load(of: file) == ["b", "c"])
  }

  @Test func iterationsSayWhichTestFailedInWhichPass() {
    var lines: [String] = []
    let reporter = TextReporter(style: Style(colors: false), verbose: false) { lines.append($0) }
    func pass(_ iteration: Int, _ status: TestStatus) -> RunReport {
      var report = RunReport(
        name: "ui · ipad", scheme: "App", destination: "ipad", outcome: status == .failed ? .failed : .passed,
        buildDuration: 0, testDuration: 0,
        tests: [TestResult(id: "T/S/a()", target: "T", suite: "S", name: "a()", status: status, duration: 0, issues: [])],
        errors: [], logPath: "", resultBundlePath: nil)
      report.iteration = iteration
      return report
    }
    func crashed(_ iteration: Int, pid: Int) -> RunReport {
      var report = pass(iteration, .passed)
      let name = "T-Runner (\(pid)) encountered an error"
      report.tests = [TestResult(id: "T/\(name)", target: "T", suite: "", name: name, status: .failed, duration: 0, issues: [])]
      report.outcome = .failed
      return report
    }
    reporter.finished([pass(1, .passed), pass(2, .failed), crashed(3, pid: 41), pass(4, .failed), crashed(5, pid: 97)])
    #expect(
      lines == [
        [
          "\nITERATIONS",
          " × ui · ipad T/S/a() failed in 2 of 5: 2, 4",
          " × ui · ipad T/T-Runner encountered an error failed in 2 of 5: 3, 5",
          "",
          " Iterations 4 failed | 1 passed (5)",
        ].joined(separator: "\n")
      ])
  }

  @Test func theTabShowsTheCountsWhileTestingThenTheOutcome() {
    var sequences: [String] = []
    let reporter = ProgramStatusReporter(id: "ipad") { sequences.append($0) }
    let failed = TestResult(id: "T/S/b()", target: "T", suite: "S", name: "b()", status: .failed, duration: 0, issues: [])
    let passed = TestResult(id: "T/S/a()", target: "T", suite: "S", name: "a()", status: .passed, duration: 0, issues: [])
    reporter.runStarted(name: "ui", scheme: "App", destination: "ipad", slowTestThreshold: 0.3)
    reporter.testFinished(passed)
    reporter.testFinished(failed)
    reporter.runFinished(
      RunReport(
        name: "ui · ipad", scheme: "App", destination: "ipad", outcome: .failed, buildDuration: 0, testDuration: 0,
        tests: [passed, failed], errors: [], logPath: "", resultBundlePath: nil))
    func sequence(_ state: String, _ message: String) -> String {
      "\u{1B}]7501;state=\(state):app=xct:id=ipad:msg=\(Data(message.utf8).base64EncodedString())\u{1B}\\"
    }
    #expect(
      sequences == [
        sequence("working", "ui: starting"), sequence("working", "ui: 1 passed"),
        sequence("working", "ui: 1 failed, 1 passed"), sequence("error", "ui: 1 failed, 1 passed"),
      ])
  }

  /// A PNG header: the signature, then the IHDR chunk with the width and height.
  func png(width: UInt32, height: UInt32, bytes: Int) -> Data {
    var data = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    for value in [width, height] { data += withUnsafeBytes(of: value.bigEndian) { Data($0) } }
    return data + Data(repeating: 7, count: bytes - data.count)
  }

  @Test func aSimulatorFrameIsAKittyImageInChunksUnderItsHeader() {
    let screen = png(width: 100, height: 200, bytes: 4000)
    let data = screen.base64EncodedString()
    let frame = SimulatorScreen.frame(png: screen, header: "ipad · Team iPad", columns: 40, rows: 30, cell: (10, 20))
    // 40 cells of 10 px are 400 px wide, so 800 px high: 40 rows of 20 px, more than 30: the rows decide. 30 rows are
    // 600 px high, so 300 px wide: 30 of the 40 cells, 5 free on each side.
    #expect(
      frame
        == "\u{1B}[H\u{1B}[2Kipad · Team iPad\u{1B}[2;6H"
        + "\u{1B}_Ga=T,f=100,i=1,q=2,C=1,r=30,m=1;\(data.prefix(4096))\u{1B}\\"
        + "\u{1B}_Gm=0;\(data.dropFirst(4096))\u{1B}\\")
  }

  @Test func aWideScreenTakesTheWholeWidthAndStandsInTheMiddleRows() {
    let screen = png(width: 200, height: 100, bytes: 100)
    let frame = SimulatorScreen.frame(png: screen, header: "ipad", columns: 40, rows: 30, cell: (10, 20))
    // 40 cells of 10 px are 400 px wide, so 200 px high: 10 rows, which fit in 30: the width decides, and 10 rows stay
    // free above and below.
    #expect(frame.contains("\u{1B}[12;1H\u{1B}_Ga=T,f=100,i=1,q=2,C=1,c=40,m=0;"))
  }

}

@Suite struct ProgressTests {
  /// xcodebuild ends every suite only when the run ends: a long run shows its counts so far, not nothing.
  @Test func aLongRunShowsItsCountsWhenNothingWasShownForAWhile() {
    var lines: [String] = []
    var clock = Date(timeIntervalSince1970: 0)
    let reporter = TextReporter(
      style: Style(colors: false), verbose: false, write: { lines.append($0) }, progressInterval: 15, now: { clock })
    func finish(_ name: String, _ status: TestStatus, after seconds: TimeInterval) {
      clock += seconds
      reporter.testFinished(
        TestResult(id: "T/S/\(name)", target: "T", suite: "S", name: name, status: status, duration: seconds, issues: []))
    }
    reporter.building()
    finish("a()", .passed, after: 10)
    finish("b()", .failed, after: 10)
    finish("c()", .passed, after: 5)
    // A retry of b() that passes: four tests, not five, and none failed.
    finish("b()", .passed, after: 1)
    finish("d()", .passed, after: 15)
    #expect(lines == [" building for testing…", " 2 tests done, 1 failed", " 4 tests done, 0 failed"])
  }
}
