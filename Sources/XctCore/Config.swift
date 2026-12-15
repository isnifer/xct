import Foundation

/// xct.config.json: the Macs, simulators and physical devices xct tests on, and the runs it makes on them. `schema/xct.config.schema.json` describes the
/// same shape for editors; `SchemaTests` keeps the two in step.
public struct XctConfig: Sendable {
  public static let fileName = "xct.config.json"

  public let file: URL
  public let devices: [String: Device]
  public let runs: [TestRun]

  public var directory: URL { file.deletingLastPathComponent() }

  /// The runs to make, each on each of its chosen devices, in the order of the configuration. Named `devices` are
  /// exactly the devices; without them a run tests on its Macs and simulators, and on its physical devices only
  /// with `physical`.
  public func steps(runs names: [String], devices chosen: [String], physical: Bool) throws -> [(run: TestRun, device: Device)] {
    if let unknown = names.first(where: { name in !runs.contains { $0.name == name } }) {
      throw XctError.configuration("no run \"\(unknown)\"; runs: \(runs.map(\.name).joined(separator: ", "))")
    }
    if let unknown = chosen.first(where: { devices[$0] == nil }) {
      throw XctError.configuration("no device \"\(unknown)\"; devices: \(devices.keys.sorted().joined(separator: ", "))")
    }
    let steps = runs.filter { names.isEmpty || names.contains($0.name) }.flatMap { run in
      run.devices.compactMap { devices[$0] }.filter { device in
        if !chosen.isEmpty { return chosen.contains(device.name) }
        if case .physical = device.kind { return physical }
        return true
      }.map { (run: run, device: $0) }
    }
    guard !steps.isEmpty else {
      throw XctError.configuration(
        chosen.isEmpty
          ? "the chosen runs test only on physical devices: name them with --device, or add --physical"
          : "no chosen run tests on \(chosen.joined(separator: ", "))")
    }
    return steps
  }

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

  static let rootKeys: Set<String> = ["$schema", "macs", "simulators", "physicalDevices", "runs"]
  static let simulatorKeys: Set<String> = ["platform", "model", "os", "simulator", "settings"]
  static let physicalDeviceKeys: Set<String> = ["platform", "udid"]
  static let runKeys: Set<String> = ["name", "project", "workspace", "package", "scheme", "devices", "xcodebuildArgs", "testEnvironment", "slowTestThreshold", "retry", "workers", "coverage"]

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
    var declared: Set<String> = []
    for section in ["macs", "simulators", "physicalDevices"] {
      guard let value = root[section] else { continue }
      guard let entries = value as? [String: Any] else {
        problem(section, "must be an object of devices by name")
        continue
      }
      for (name, entry) in entries.sorted(by: { $0.key < $1.key }) {
        let path = "\(section).\(name)"
        if !isName(name) { problem(path, nameRule) }
        if !declared.insert(name).inserted { problem(path, "\"\(name)\" names another device too") }
        let device =
          switch section {
          case "macs": parseMac(name: name, entry, path: path, problem: problem)
          case "simulators": parseSimulator(name: name, entry, path: path, problem: problem)
          default: parsePhysicalDevice(name: name, entry, path: path, problem: problem)
          }
        if let device { devices[name] = device }
      }
    }

    var runs: [TestRun] = []
    if let entries = root["runs"] as? [Any], !entries.isEmpty {
      for (index, entry) in entries.enumerated() {
        if let run = parseRun(entry, path: "runs[\(index)]", devices: declared, problem: problem) {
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

  static let devicePlatforms = Platform.allCases.filter { $0 != .macOS }

  /// The fields every simulator and physical device shares: an object with a platform other than macOS.
  private static func deviceEntry(
    _ entry: Any, path: String, allowed: Set<String>, of what: String, problem: (String, String) -> Void
  ) -> (entry: [String: Any], platform: Platform)? {
    guard let entry = entry as? [String: Any] else {
      problem(path, "must be an object")
      return nil
    }
    let unknown = entry.keys.sorted().filter { !allowed.contains($0) }
    for key in unknown { problem("\(path).\(key)", "is not a key of \(what)") }
    let platforms = devicePlatforms.map(\.rawValue).joined(separator: ", ")
    guard let name = entry["platform"] as? String else {
      problem("\(path).platform", "is required: one of \(platforms)")
      return nil
    }
    guard let platform = Platform(rawValue: name), platform != .macOS else {
      problem("\(path).platform", "\"\(name)\" is not a platform of \(what): use one of \(platforms)")
      return nil
    }
    return unknown.isEmpty ? (entry, platform) : nil
  }

  private static func parseMac(
    name: String, _ value: Any, path: String, problem: (String, String) -> Void
  ) -> Device? {
    guard let entry = value as? [String: Any], entry.isEmpty else {
      problem(path, "must be {}: this Mac takes no keys")
      return nil
    }
    return Device(name: name, platform: .macOS, kind: .mac)
  }

  private static func parseSimulator(
    name: String, _ value: Any, path: String, problem: (String, String) -> Void
  ) -> Device? {
    guard let (entry, platform) = deviceEntry(value, path: path, allowed: simulatorKeys, of: "a simulator", problem: problem)
    else { return nil }
    var valid = true
    func string(_ key: String) -> String? {
      guard let value = entry[key] else { return nil }
      guard let text = value as? String, !text.isEmpty else {
        problem("\(path).\(key)", "must be a non-empty string")
        valid = false
        return nil
      }
      return text
    }
    let model = string("model")
    if entry["model"] == nil {
      problem("\(path).model", "is required: the device type, e.g. \"iPhone 17 Pro\"")
      valid = false
    }
    let os = string("os")
    if let os, !isVersion(os) {
      problem("\(path).os", "\"\(os)\" is not a version like \"26.2\" or \"26\"")
      valid = false
    }
    let simulator = string("simulator")
    var settings = SimulatorSettings()
    if let value = entry["settings"] {
      if let parsed = SimulatorSettings.parse(value, platform: platform, path: "\(path).settings", problem: problem) {
        settings = parsed
      } else {
        valid = false
      }
    }
    guard valid, let model else { return nil }
    return Device(
      name: name, platform: platform, kind: .simulator(model: model, os: os, simulator: simulator, settings: settings))
  }

  private static func parsePhysicalDevice(
    name: String, _ value: Any, path: String, problem: (String, String) -> Void
  ) -> Device? {
    guard
      let (entry, platform) = deviceEntry(
        value, path: path, allowed: physicalDeviceKeys, of: "a physical device", problem: problem)
    else { return nil }
    guard let udid = entry["udid"] as? String, !udid.isEmpty else {
      problem("\(path).udid", "is required: the identifier `xcrun devicectl list devices` shows")
      return nil
    }
    return Device(name: name, platform: platform, kind: .physical(udid: udid))
  }

  private static func parseRun(
    _ entry: Any, path: String, devices: Set<String>, problem: (String, String) -> Void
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
        if !devices.contains(device) {
          fail("devices[\(index)]", "\"\(device)\" is not a device of macs, simulators or physicalDevices: \(devices.sorted().joined(separator: ", "))")
        } else if list[..<index].contains(device) {
          fail("devices[\(index)]", "\"\(device)\" is listed twice")
        }
      }
    } else {
      fail("devices", "needs at least one of \(devices.sorted().joined(separator: ", "))")
    }

    var arguments: [String] = []
    if let value = entry["xcodebuildArgs"] {
      if let list = value as? [String] { arguments = list } else { fail("xcodebuildArgs", "must be an array of strings") }
    }

    var environment: [String: String] = [:]
    if let value = entry["testEnvironment"] {
      if let variables = value as? [String: String] {
        for key in variables.keys.sorted() where key.wholeMatch(of: /[A-Za-z_][A-Za-z0-9_]*/) == nil {
          fail("testEnvironment.\(key)", "is not a variable name: letters, digits and underscores, not starting with a digit")
        }
        environment = variables
      } else {
        fail("testEnvironment", "must be an object of strings")
      }
    }

    var slowTestThreshold = TestRun.defaultSlowTestThreshold
    if let value = entry["slowTestThreshold"] {
      if CFGetTypeID(value as CFTypeRef) == CFNumberGetTypeID(), let milliseconds = value as? Int, milliseconds > 0 {
        slowTestThreshold = milliseconds
      } else {
        fail("slowTestThreshold", "must be a whole number of milliseconds above 0")
      }
    }

    var retry = 0
    if let value = entry["retry"] {
      if CFGetTypeID(value as CFTypeRef) == CFNumberGetTypeID(), let count = value as? Int, count >= 0 {
        retry = count
      } else {
        fail("retry", "must be a whole number of attempts, 0 or more")
      }
    }

    var workers = 1
    if let value = entry["workers"] {
      if CFGetTypeID(value as CFTypeRef) == CFNumberGetTypeID(), let count = value as? Int, count >= 1 {
        workers = count
      } else {
        fail("workers", "must be a whole number of simulators, 1 or more")
      }
    }

    var coverage = TestRun.Coverage()
    if let value = entry["coverage"] {
      if let object = value as? [String: Any] {
        for key in object.keys.sorted() where !["enabled", "lines", "targets"].contains(key) {
          fail("coverage.\(key)", "is not a coverage option: use enabled, lines, targets")
        }
        if let enabled = object["enabled"] {
          if CFGetTypeID(enabled as CFTypeRef) == CFBooleanGetTypeID(), let flag = enabled as? Bool {
            coverage.enabled = flag
          } else {
            fail("coverage.enabled", "must be true or false")
          }
        }
        if let lines = object["lines"] {
          if CFGetTypeID(lines as CFTypeRef) == CFNumberGetTypeID(), let percent = lines as? Double, (0...100).contains(percent) {
            coverage.lines = percent
          } else {
            fail("coverage.lines", "must be a percent from 0 to 100")
          }
        }
        if let targets = object["targets"] {
          if let names = targets as? [String], !names.isEmpty {
            coverage.targets = names
          } else {
            fail("coverage.targets", "must be a non-empty array of target names")
          }
        }
      } else {
        fail("coverage", "must be an object: { \"enabled\": true, \"lines\": 80 }")
      }
    }

    guard valid, let name else { return nil }
    return TestRun(
      name: name, container: container, scheme: string("scheme"), devices: runDevices, xcodebuildArgs: arguments,
      testEnvironment: environment, slowTestThreshold: slowTestThreshold, retry: retry, workers: workers,
      coverage: coverage)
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
    case physical(udid: String)
  }

  public let name: String
  public let platform: Platform
  public let kind: Kind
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
  /// Environment variables the tests see; xct passes them to the test runner.
  public let testEnvironment: [String: String]
  /// Milliseconds after which a passing test shows as slow.
  public var slowTestThreshold = defaultSlowTestThreshold
  /// vitest's default.
  public static let defaultSlowTestThreshold = 300
  /// Attempts after a failure; a test that passes on one is flaky, not failed.
  public var retry = 0
  /// Copies of each simulator that test at once, each with its share of the suites.
  public var workers = 1
  public var coverage = Coverage()

  public struct Coverage: Equatable, Sendable {
    /// Measure on every run, not only with `--coverage`.
    public var enabled = false
    /// The minimum percent of covered lines; below it the run fails.
    public var lines: Double?
    /// The targets measured; default every target that is not a test target.
    public var targets: [String]?
  }
}
