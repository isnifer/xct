import Foundation

/// Simulator settings xct applies before each run; a missing one is left as the simulator has it.
public struct SimulatorSettings: Equatable, Sendable {
  /// Off: text goes through the on-screen keyboard. With the Mac's keyboard connected iOS shows its shortcut bar
  /// instead, and XCUITest can wait a minute for the app to settle at each step while a text field has focus.
  public var hardwareKeyboard: Bool?
  /// Off: iOS never offers to save a password over the app after a sign-in.
  public var passwordAutoFill: Bool?
  /// Fixed status bar values, so screenshots do not change with the clock, the network or the battery.
  public var statusBar: StatusBar?
  /// `xcrun simctl ui <udid> appearance`: light or dark.
  public var appearance: String?
  /// `xcrun simctl ui <udid> increase_contrast`.
  public var increaseContrast: Bool?
  /// `xcrun simctl ui <udid> content_size`: the Dynamic Type size.
  public var contentSize: String?
  /// Settings > Accessibility > Reduce Motion, which UIKit, SwiftUI and the focus engine follow.
  public var reduceMotion: Bool?

  public init(
    hardwareKeyboard: Bool? = nil, passwordAutoFill: Bool? = nil, statusBar: StatusBar? = nil, appearance: String? = nil,
    increaseContrast: Bool? = nil, contentSize: String? = nil, reduceMotion: Bool? = nil
  ) {
    self.reduceMotion = reduceMotion
    self.hardwareKeyboard = hardwareKeyboard
    self.passwordAutoFill = passwordAutoFill
    self.statusBar = statusBar
    self.appearance = appearance
    self.increaseContrast = increaseContrast
    self.contentSize = contentSize
  }

  static let choices: [String: [String]] = [
    "appearance": ["light", "dark"],
    "contentSize": [
      "extra-small", "small", "medium", "large", "extra-large", "extra-extra-large", "extra-extra-extra-large",
      "accessibility-medium", "accessibility-large", "accessibility-extra-large", "accessibility-extra-extra-large",
      "accessibility-extra-extra-extra-large",
    ],
  ]
  /// Settings simctl supports on iOS only: tvOS answers "unsupported" to the ui options (checked with Xcode 27.2).
  static let iOSOnly: Set<String> = ["passwordAutoFill", "statusBar", "appearance", "increaseContrast", "contentSize"]

  /// The overrides of `xcrun simctl status_bar <udid> override`, under the same names.
  public struct StatusBar: Equatable, Sendable {
    public var time: String?
    public var dataNetwork: String?
    public var wifiMode: String?
    public var wifiBars: Int?
    public var cellularMode: String?
    public var cellularBars: Int?
    public var operatorName: String?
    public var batteryState: String?
    public var batteryLevel: Int?

    public init(
      time: String? = nil, dataNetwork: String? = nil, wifiMode: String? = nil, wifiBars: Int? = nil,
      cellularMode: String? = nil, cellularBars: Int? = nil, operatorName: String? = nil, batteryState: String? = nil,
      batteryLevel: Int? = nil
    ) {
      self.time = time
      self.dataNetwork = dataNetwork
      self.wifiMode = wifiMode
      self.wifiBars = wifiBars
      self.cellularMode = cellularMode
      self.cellularBars = cellularBars
      self.operatorName = operatorName
      self.batteryState = batteryState
      self.batteryLevel = batteryLevel
    }

    var arguments: [String] {
      [
        time.map { ["--time", $0] }, dataNetwork.map { ["--dataNetwork", $0] }, wifiMode.map { ["--wifiMode", $0] },
        wifiBars.map { ["--wifiBars", String($0)] }, cellularMode.map { ["--cellularMode", $0] },
        cellularBars.map { ["--cellularBars", String($0)] }, operatorName.map { ["--operatorName", $0] },
        batteryState.map { ["--batteryState", $0] }, batteryLevel.map { ["--batteryLevel", String($0)] },
      ].compactMap { $0 }.flatMap { $0 }
    }

    static let choices: [String: [String]] = [
      "dataNetwork": ["hide", "wifi", "3g", "4g", "lte", "lte-a", "lte+", "5g", "5g+", "5g-uwb", "5g-uc"],
      "wifiMode": ["searching", "failed", "active"],
      "cellularMode": ["notSupported", "searching", "failed", "active"],
      "batteryState": ["charging", "charged", "discharging"],
    ]
    static let ranges: [String: ClosedRange<Int>] = ["wifiBars": 0...3, "cellularBars": 0...4, "batteryLevel": 0...100]
    /// simctl shows any text verbatim, but a string that starts as a date must be an ISO 8601 date and time with
    /// fractions of a second: it refuses "2026-12-14T05:41:00Z" and "2026-12-14" (checked with Xcode 27.2).
    static func isTime(_ text: String) -> Bool {
      guard text.wholeMatch(of: /\d{4}-.*/) != nil else { return true }
      let format = ISO8601DateFormatter()
      format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
      return format.date(from: text) != nil
    }

    static let keys: Set<String> = Set(choices.keys).union(ranges.keys).union(["time", "operatorName"])
  }

  static let keys: Set<String> = [
    "hardwareKeyboard", "passwordAutoFill", "statusBar", "appearance", "increaseContrast", "contentSize", "reduceMotion",
  ]

  /// The settings of a simulator entry, or nil after reporting every problem.
  static func parse(_ value: Any, platform: Platform, path: String, problem: (String, String) -> Void) -> SimulatorSettings? {
    guard let object = value as? [String: Any] else {
      problem(path, "must be an object")
      return nil
    }
    var valid = true
    func fail(_ key: String, _ message: String) {
      problem("\(path).\(key)", message)
      valid = false
    }
    for key in object.keys.sorted() where !keys.contains(key) {
      fail(key, "is not a simulator setting: use \(keys.sorted().joined(separator: ", "))")
    }
    func flag(_ key: String) -> Bool? {
      guard let value = object[key] else { return nil }
      guard CFGetTypeID(value as CFTypeRef) == CFBooleanGetTypeID(), let flag = value as? Bool else {
        fail(key, "must be true or false")
        return nil
      }
      return flag
    }
    func choice(_ key: String) -> String? {
      guard let value = object[key] else { return nil }
      guard let text = value as? String, let choices = choices[key], choices.contains(text) else {
        fail(key, "must be one of \(choices[key]!.joined(separator: ", "))")
        return nil
      }
      return text
    }
    var settings = SimulatorSettings(
      hardwareKeyboard: flag("hardwareKeyboard"), passwordAutoFill: flag("passwordAutoFill"),
      appearance: choice("appearance"), increaseContrast: flag("increaseContrast"), contentSize: choice("contentSize"),
      reduceMotion: flag("reduceMotion"))
    if platform != .iOS {
      for key in object.keys.sorted() where iOSOnly.contains(key) { fail(key, "exists only on iOS") }
    }

    if let value = object["statusBar"] {
      let barPath = "statusBar"
      if let bar = value as? [String: Any], !bar.isEmpty {
        for key in bar.keys.sorted() where !StatusBar.keys.contains(key) {
          fail("\(barPath).\(key)", "is not a status bar override: use \(StatusBar.keys.sorted().joined(separator: ", "))")
        }
        func text(_ key: String) -> String? {
          guard let value = bar[key] else { return nil }
          guard let text = value as? String else {
            fail("\(barPath).\(key)", "must be a string")
            return nil
          }
          if key == "time", !StatusBar.isTime(text) {
            fail(
              "\(barPath).time",
              "\"\(text)\" is a date simctl refuses: write it with fractions of a second, e.g. \"2026-12-14T05:41:00.000Z\", or text such as \"9:41\"")
            return nil
          }
          if let choices = StatusBar.choices[key], !choices.contains(text) {
            fail("\(barPath).\(key)", "\"\(text)\" is not one of \(choices.joined(separator: ", "))")
            return nil
          }
          return text
        }
        func number(_ key: String) -> Int? {
          guard let value = bar[key], let range = StatusBar.ranges[key] else { return nil }
          guard CFGetTypeID(value as CFTypeRef) == CFNumberGetTypeID(), let number = value as? Int, range.contains(number)
          else {
            fail("\(barPath).\(key)", "must be a whole number from \(range.lowerBound) to \(range.upperBound)")
            return nil
          }
          return number
        }
        settings.statusBar = StatusBar(
          time: text("time"), dataNetwork: text("dataNetwork"), wifiMode: text("wifiMode"), wifiBars: number("wifiBars"),
          cellularMode: text("cellularMode"), cellularBars: number("cellularBars"), operatorName: text("operatorName"),
          batteryState: text("batteryState"), batteryLevel: number("batteryLevel"))
      } else {
        fail(barPath, "must be an object with at least one override")
      }
    }
    return valid ? settings : nil
  }

  /// The files iOS keeps its effective restrictions in; they exist after the simulator's first boot.
  static let restrictionFiles = [
    "Containers/Shared/SystemGroup/systemgroup.com.apple.configurationprofiles/Library/ConfigurationProfiles/UserSettings.plist",
    "Library/UserConfigurationProfiles/EffectiveUserSettings.plist",
    "Library/UserConfigurationProfiles/PublicInfo/PublicEffectiveUserSettings.plist",
  ]

  /// Applies the settings. A status bar, Reduce Motion and the ui settings boot the simulator; it stays up for the run.
  func apply(to udid: String, booted: Bool) throws {
    if let hardwareKeyboard {
      _ = try Shell.run(
        "/usr/bin/defaults",
        [
          "write", "com.apple.iphonesimulator", "DevicePreferences", "-dict-add", udid,
          "{ ConnectHardwareKeyboard = \(hardwareKeyboard ? 1 : 0); }",
        ])
    }
    let data = FileManager.default.homeDirectoryForCurrentUser
      .appending(path: "Library/Developer/CoreSimulator/Devices/\(udid)/data")
    if let passwordAutoFill {
      let files = Self.restrictionFiles.map { data.appending(path: $0) }
      if !booted, !files.allSatisfy({ FileManager.default.fileExists(atPath: $0.path) }) {
        _ = try Shell.capture(["simctl", "bootstatus", udid, "-b"])
        _ = try Shell.capture(["simctl", "shutdown", udid])
      }
      for file in files {
        _ = try Shell.run(
          "/usr/bin/plutil",
          ["-replace", "restrictedBool.allowPasswordAutoFill.value", "-bool", passwordAutoFill ? "YES" : "NO", file.path])
      }
    }
    let ui = [
      appearance.map { ["appearance", $0] }, increaseContrast.map { ["increase_contrast", $0 ? "enabled" : "disabled"] },
      contentSize.map { ["content_size", $0] },
    ].compactMap { $0 }
    if statusBar != nil || !ui.isEmpty || reduceMotion != nil {
      // simctl changes these in a running simulator only.
      _ = try Shell.capture(["simctl", "bootstatus", udid, "-b"])
    }
    if let reduceMotion {
      // Through the simulator's own preferences daemon: a file edited while it is shut down loses to the
      // accessibility migration of its first boot (checked with iOS 27.0).
      _ = try Shell.capture([
        "simctl", "spawn", udid, "defaults", "write", "com.apple.Accessibility", "ReduceMotionEnabled", "-bool",
        reduceMotion ? "YES" : "NO",
      ])
    }
    if let statusBar { _ = try Shell.capture(["simctl", "status_bar", udid, "override"] + statusBar.arguments) }
    for option in ui { _ = try Shell.capture(["simctl", "ui", udid] + option) }
  }
}
