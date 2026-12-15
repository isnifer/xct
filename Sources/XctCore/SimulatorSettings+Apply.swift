import Foundation

extension SimulatorSettings {
  /// The files iOS keeps its effective restrictions in; they exist after the simulator's first boot.
  static let restrictionFiles = [
    "Containers/Shared/SystemGroup/systemgroup.com.apple.configurationprofiles/Library/ConfigurationProfiles/UserSettings.plist",
    "Library/UserConfigurationProfiles/EffectiveUserSettings.plist",
    "Library/UserConfigurationProfiles/PublicInfo/PublicEffectiveUserSettings.plist",
  ]

  func apply(to udid: String, booted: Bool) throws {
    if let hardwareKeyboard {
      _ = try Shell.run(
        "/usr/bin/defaults",
        ["write", "com.apple.iphonesimulator", "DevicePreferences", "-dict-add", udid,
         "{ ConnectHardwareKeyboard = \(hardwareKeyboard ? 1 : 0); }"])
    }
    if let passwordAutoFill {
      let data = FileManager.default.homeDirectoryForCurrentUser
        .appending(path: "Library/Developer/CoreSimulator/Devices/\(udid)/data")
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
  }
}
