import Foundation

/// xct.config.json: the devices xct tests on and the runs it makes on them. `schema/xct.config.schema.json` describes the
/// same shape for editors; `SchemaTests` keeps the two in step.
public struct XctConfig: Sendable {
  public static let fileName = "xct.config.json"

  public let file: URL
  public let devices: [String: Device]
  public let runs: [TestRun]

  public var directory: URL { file.deletingLastPathComponent() }

  /// The nearest xct.config.json in `start` or a directory above it.
  public static func find(from start: URL) -> URL? {
    var directory = start.standardizedFileURL
    while true {
      let file = directory.appending(path: fileName)
      if FileManager.default.fileExists(atPath: file.path) { return file }
      let parent = directory.deletingLastPathComponent()
      if parent.path == directory.path { return nil }
      directory = parent
    }
  }

  public static func load(_ file: URL) throws -> XctConfig {
    let data: Data
    do { data = try Data(contentsOf: file) } catch {
      throw XctError.configuration("cannot read \(file.path): \(error.localizedDescription)")
    }
    switch parse(data, file: file) {
    case .success(let config): return config
    case .failure(let problems): throw XctError.invalidConfiguration(file: file.path, problems: problems.problems)
    }
  }

  static let rootKeys: Set<String> = ["$schema", "devices", "runs"]
  static let macKeys: Set<String> = ["platform"]
  static let simulatorKeys: Set<String> = ["platform", "model", "os", "simulator", "settings"]
  static let settingsKeys: Set<String> = ["hardwareKeyboard", "passwordAutoFill"]
  static let realDeviceKeys: Set<String> = ["platform", "udid"]
  static let runKeys: Set<String> = ["name", "project", "workspace", "package", "scheme", "devices", "xcodebuildArgs"]

  public struct Problems: Error { public let problems: [ConfigProblem] }

  /// Every problem of the file at once, each with its JSON path, so one edit fixes them all.
  public static func parse(_ data: Data, file: URL) -> Result<XctConfig, Problems> {
    var problems: [ConfigProblem] = []
    func problem(_ path: String, _ message: String) { problems.append(ConfigProblem(path: path, message: message)) }

    guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      return .failure(Problems(problems: [ConfigProblem(path: "", message: "is not a JSON object")]))
    }
    for key in root.keys.sorted() where !rootKeys.contains(key) { problem(key, "is not a key of the configuration") }

    var devices: [String: Device] = [:]
    if let entries = root["devices"] as? [String: Any], !entries.isEmpty {
      for (name, entry) in entries.sorted(by: { $0.key < $1.key }) {
        let path = "devices.\(name)"
        if !isName(name) { problem(path, nameRule) }
        if let device = parseDevice(name: name, entry, path: path, problem: problem) { devices[name] = device }
      }
    } else {
      problem("devices", "needs at least one device, e.g. \"mac\": { \"platform\": \"macOS\" }")
    }

    var runs: [TestRun] = []
    if let entries = root["runs"] as? [Any], !entries.isEmpty {
      for (index, entry) in entries.enumerated() {
        if let run = parseRun(entry, path: "runs[\(index)]", devices: root["devices"] as? [String: Any] ?? [:], problem: problem) {
          if runs.contains(where: { $0.name == run.name }) {
            problem("runs[\(index)].name", "\"\(run.name)\" names another run too")
          }
          runs.append(run)
        }
      }
    } else {
      problem("runs", "needs at least one run, e.g. { \"name\": \"tests\", \"devices\": [\"mac\"] }")
    }

    guard problems.isEmpty else { return .failure(Problems(problems: problems)) }
    return .success(XctConfig(file: file, devices: devices, runs: runs))
  }

  static let nameRule = "must be lower case letters, digits and dashes, starting with a letter or a digit"

  static func isName(_ text: String) -> Bool {
    guard let first = text.unicodeScalars.first, first != "-" else { return false }
    return text.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" }
  }

  static func isVersion(_ text: String) -> Bool {
    let parts = text.split(separator: ".", omittingEmptySubsequences: false)
    return (1...3).contains(parts.count) && parts.allSatisfy { !$0.isEmpty && $0.allSatisfy(\.isASCII) && $0.allSatisfy(\.isNumber) }
  }

  private static func parseDevice(
    name: String, _ entry: Any, path: String, problem: (String, String) -> Void
  ) -> Device? {
    guard let entry = entry as? [String: Any] else {
      problem(path, "must be an object")
      return nil
    }
    guard let platformName = entry["platform"] as? String else {
      problem("\(path).platform", "is required: one of \(Platform.allCases.map(\.rawValue).joined(separator: ", "))")
      return nil
    }
    guard let platform = Platform(rawValue: platformName) else {
      problem(
        "\(path).platform",
        "\"\(platformName)\" is not a platform: use one of \(Platform.allCases.map(\.rawValue).joined(separator: ", "))")
      return nil
    }
    func string(_ key: String) -> String? {
      guard let value = entry[key] else { return nil }
      guard let text = value as? String, !text.isEmpty else {
        problem("\(path).\(key)", "must be a non-empty string")
        return nil
      }
      return text
    }
    func unknownKeys(allowed: Set<String>, of what: String) -> Bool {
      let unknown = entry.keys.sorted().filter { !allowed.contains($0) }
      for key in unknown { problem("\(path).\(key)", "is not a key of \(what)") }
      return !unknown.isEmpty
    }

    if platform == .macOS {
      return unknownKeys(allowed: macKeys, of: "a macOS device: it takes only platform")
        ? nil : Device(name: name, platform: platform, kind: .mac)
    }
    switch (entry["model"] != nil, entry["udid"] != nil) {
    case (true, true):
      problem(path, "has both model and udid: a simulator takes model, a real device udid")
      return nil
    case (false, false):
      problem(path, "needs model for a simulator, e.g. \"iPhone 17 Pro\", or udid for a real device")
      return nil
    case (true, false):
      if unknownKeys(allowed: simulatorKeys, of: "a simulator") { return nil }
      let os = string("os")
      if let os, !isVersion(os) { problem("\(path).os", "\"\(os)\" is not a version like \"26.2\" or \"26\"") }
      var settings = SimulatorSettings()
      var settingsValid = true
      if let value = entry["settings"] {
        if let object = value as? [String: Any] {
          for key in object.keys.sorted() where !settingsKeys.contains(key) {
            problem("\(path).settings.\(key)", "is not a simulator setting: use \(settingsKeys.sorted().joined(separator: " or "))")
            settingsValid = false
          }
          func flag(_ key: String) -> Bool? {
            guard let value = object[key] else { return nil }
            guard let flag = value as? Bool, CFGetTypeID(value as CFTypeRef) == CFBooleanGetTypeID() else {
              problem("\(path).settings.\(key)", "must be true or false")
              settingsValid = false
              return nil
            }
            return flag
          }
          settings = SimulatorSettings(hardwareKeyboard: flag("hardwareKeyboard"), passwordAutoFill: flag("passwordAutoFill"))
          if settings.passwordAutoFill != nil, platform != .iOS {
            problem("\(path).settings.passwordAutoFill", "exists only on iOS")
            settingsValid = false
          }
        } else {
          problem("\(path).settings", "must be an object")
          settingsValid = false
        }
      }
      guard let model = string("model"), settingsValid else { return nil }
      return Device(
        name: name, platform: platform,
        kind: .simulator(model: model, os: os, simulator: string("simulator"), settings: settings))
    case (false, true):
      if unknownKeys(allowed: realDeviceKeys, of: "a real device") { return nil }
      return string("udid").map { Device(name: name, platform: platform, kind: .realDevice(udid: $0)) }
    }
  }

  private static func parseRun(
    _ entry: Any, path: String, devices: [String: Any], problem: (String, String) -> Void
  ) -> TestRun? {
    guard let entry = entry as? [String: Any] else {
      problem(path, "must be an object")
      return nil
    }
    var valid = true
    func fail(_ key: String, _ message: String) {
      problem(key.isEmpty ? path : "\(path).\(key)", message)
      valid = false
    }
    for key in entry.keys.sorted() where !runKeys.contains(key) { fail(key, "is not a key of a run") }
    func string(_ key: String) -> String? {
      guard let value = entry[key] else { return nil }
      guard let text = value as? String, !text.isEmpty else {
        fail(key, "must be a non-empty string")
        return nil
      }
      return text
    }

    let name = string("name")
    if name == nil, entry["name"] == nil { fail("name", "is required") }
    if let name, !isName(name) { fail("name", nameRule) }

    let containers = ["project", "workspace", "package"].filter { entry[$0] != nil }
    if containers.count > 1 { fail("", "takes one of project, workspace and package, not \(containers.joined(separator: " and "))") }
    var container: TestRun.Container?
    if let project = string("project") {
      if !project.hasSuffix(".xcodeproj") { fail("project", "\"\(project)\" is not an .xcodeproj") }
      container = .project(project)
    }
    if let workspace = string("workspace") {
      if !workspace.hasSuffix(".xcworkspace") { fail("workspace", "\"\(workspace)\" is not an .xcworkspace") }
      container = .workspace(workspace)
    }
    if let package = string("package") { container = .package(package) }

    var runDevices: [String] = []
    if let list = entry["devices"] as? [String], !list.isEmpty {
      runDevices = list
      for (index, device) in list.enumerated() {
        if devices[device] == nil {
          fail("devices[\(index)]", "\"\(device)\" is not in devices: \(devices.keys.sorted().joined(separator: ", "))")
        } else if list[..<index].contains(device) {
          fail("devices[\(index)]", "\"\(device)\" is listed twice")
        }
      }
    } else {
      fail("devices", "needs at least one name of devices: \(devices.keys.sorted().joined(separator: ", "))")
    }

    var arguments: [String] = []
    if let value = entry["xcodebuildArgs"] {
      if let list = value as? [String] { arguments = list } else { fail("xcodebuildArgs", "must be an array of strings") }
    }

    guard valid, let name else { return nil }
    return TestRun(
      name: name, container: container, scheme: string("scheme"), devices: runDevices, xcodebuildArgs: arguments)
  }
}

public struct ConfigProblem: Equatable, Sendable, CustomStringConvertible {
  /// Where in the file, e.g. `runs[1].devices[0]`; empty for the whole file.
  public let path: String
  public let message: String

  public var description: String { path.isEmpty ? message : "\(path) \(message)" }
}

public enum Platform: String, CaseIterable, Codable, Sendable {
  case macOS, iOS, tvOS, watchOS, visionOS
}

public struct Device: Equatable, Sendable {
  public enum Kind: Equatable, Sendable {
    case mac
    case simulator(model: String, os: String?, simulator: String?, settings: SimulatorSettings)
    case realDevice(udid: String)
  }

  public let name: String
  public let platform: Platform
  public let kind: Kind
}

/// Simulator settings xct applies before each run; a missing one is left as the simulator has it.
public struct SimulatorSettings: Equatable, Sendable {
  /// Off: text goes through the on-screen keyboard. With the Mac's keyboard connected iOS shows its shortcut bar
  /// instead, and XCUITest can wait a minute for the app to settle at each step while a text field has focus.
  public var hardwareKeyboard: Bool?
  /// Off: iOS never offers to save a password over the app after a sign-in.
  public var passwordAutoFill: Bool?

  public init(hardwareKeyboard: Bool? = nil, passwordAutoFill: Bool? = nil) {
    self.hardwareKeyboard = hardwareKeyboard
    self.passwordAutoFill = passwordAutoFill
  }
}

public struct TestRun: Equatable, Sendable {
  public enum Container: Equatable, Sendable {
    case project(String)
    case workspace(String)
    /// The directory of a Swift package; xcodebuild runs there.
    case package(String)
  }

  public let name: String
  public let container: Container?
  public let scheme: String?
  public let devices: [String]
  public let xcodebuildArgs: [String]
}
