import Foundation

public struct DoctorCheck: Equatable, Sendable {
  public enum Level: Sendable { case ok, warning, failure }

  public let level: Level
  public let subject: String
  public let message: String
}

/// Checks the configuration against its rules and against this Mac: Xcode, the runtimes, models and physical devices the
/// devices name, and the projects and schemes the runs name. Nothing is built, booted or created.
public enum Doctor {
  public static func check(file: URL) -> [DoctorCheck] {
    let config: XctConfig
    switch (try? Data(contentsOf: file)).map({ XctConfig.parse($0, file: file) }) {
    case .none:
      return [DoctorCheck(level: .failure, subject: XctConfig.fileName, message: "cannot be read")]
    case .failure(let problems):
      return problems.problems.map { DoctorCheck(level: .failure, subject: XctConfig.fileName, message: $0.description) }
    case .success(let parsed):
      config = parsed
    }
    var checks = [DoctorCheck(level: .ok, subject: XctConfig.fileName, message: "follows the schema")]
    checks.append(checkXcode())

    let simulators = Result { try SimulatorCatalog.load() }
    let physicalDevices = Result { try PhysicalDevices.load() }
    for (name, device) in config.devices.sorted(by: { $0.key < $1.key }) {
      let subject = "device \(name)"
      if !config.runs.contains(where: { $0.devices.contains(name) }) {
        checks.append(DoctorCheck(level: .warning, subject: subject, message: "no run tests on it: add it to a run's devices, or remove it"))
      }
      checks.append(check(device, subject: subject, simulators: simulators, physicalDevices: physicalDevices))
    }
    for run in config.runs { checks.append(check(run, root: config.directory)) }
    return checks
  }

  static let minimumXcode = 26

  private static func checkXcode() -> DoctorCheck {
    do {
      let version = String(decoding: try Shell.capture(["xcodebuild", "-version"]), as: UTF8.self)
        .split(separator: "\n").first.map(String.init) ?? ""
      let major = version.split(separator: " ").last?.split(separator: ".").first.flatMap { Int($0) } ?? 0
      guard major >= minimumXcode else {
        return DoctorCheck(level: .failure, subject: "Xcode", message: "\(version): xct needs Xcode \(minimumXcode) or newer; install it and select it with sudo xcode-select -s <path to Xcode.app>")
      }
      let schema = try ResultBundle.schemaVersion()
      _ = try Shell.capture(["xcresulttool", "get", "test-results", "tests", "--schema", "--schema-version", schema])
      guard ResultBundle.hasSourceLocations(schema) else {
        return DoctorCheck(
          level: .warning, subject: "Xcode",
          message: "\(version): its result bundles (schema \(schema)) give failures without their file and line")
      }
      return DoctorCheck(level: .ok, subject: "Xcode", message: version)
    } catch {
      return DoctorCheck(level: .failure, subject: "Xcode", message: "\(error)")
    }
  }

  private static func check(
    _ device: Device, subject: String, simulators: Result<SimulatorCatalog, any Error>,
    physicalDevices: Result<[PhysicalDevices.Entry], any Error>
  ) -> DoctorCheck {
    do {
      switch device.kind {
      case .mac:
        return DoctorCheck(level: .ok, subject: subject, message: "this Mac")
      case .simulator(let model, let os, let simulator, _):
        switch try simulators.get().choose(platform: device.platform, model: model, os: os, simulator: simulator) {
        case .existing(_, let name, let runtime, _):
          return DoctorCheck(level: .ok, subject: subject, message: "simulator \(name) · \(runtime)")
        case .create(let name, _, _, let runtimeName):
          return DoctorCheck(
            level: .ok, subject: subject, message: "simulator \(name) · \(runtimeName), created on the first run")
        }
      case .physical(let udid):
        guard let entry = try physicalDevices.get().first(where: { $0.udid == udid }) else {
          return DoctorCheck(level: .failure, subject: subject, message: "\(udid) is not paired with this Mac: pair it in Xcode > Window > Devices and Simulators, or fix the udid (xcrun devicectl list devices shows the paired ones)")
        }
        guard entry.platform == device.platform.rawValue else {
          return DoctorCheck(
            level: .failure, subject: subject, message: "\(entry.name) is a \(entry.platform) device, not \(device.platform.rawValue)")
        }
        return DoctorCheck(
          level: entry.connected ? .ok : .warning, subject: subject,
          message: entry.connected ? entry.name : "\(entry.name) is paired but not reachable now: unlock it and keep it on this Mac's network, or test without it")
      }
    } catch {
      return DoctorCheck(level: .failure, subject: subject, message: "\(error)")
    }
  }

  private static func check(_ run: TestRun, root: URL) -> DoctorCheck {
    let subject = "run \(run.name)"
    let (container, directory) = Schemes.location(of: run, in: root)
    let path = container.last.map(URL.init(fileURLWithPath:)) ?? directory
    guard FileManager.default.fileExists(atPath: path.path) else {
      return DoctorCheck(level: .failure, subject: subject, message: "\(path.path) does not exist; paths are relative to \(XctConfig.fileName)")
    }
    do {
      let scheme: String
      if let named = run.scheme {
        let schemes = try Schemes.list(container: container, directory: directory)
        guard schemes.contains(named) else {
          return DoctorCheck(
            level: .failure, subject: subject,
            message: "no scheme \"\(named)\"; there are: \(schemes.joined(separator: ", "))")
        }
        scheme = named
      } else {
        scheme = try Schemes.detect(container: container, directory: directory)
      }
      return DoctorCheck(level: .ok, subject: subject, message: "\(scheme) on \(run.devices.joined(separator: ", "))")
    } catch {
      return DoctorCheck(level: .failure, subject: subject, message: "\(error)")
    }
  }
}

/// The physical devices paired with this Mac, as `xcrun devicectl list devices` reports them.
enum PhysicalDevices {
  struct Entry {
    let udid: String
    let name: String
    let platform: String
    let connected: Bool
  }

  static func load() throws -> [Entry] {
    struct Output: Decodable {
      struct Result: Decodable { let devices: [Device] }
      struct Device: Decodable {
        struct Hardware: Decodable {
          let udid: String?
          let platform: String?
        }
        struct Properties: Decodable { let name: String? }
        struct Connection: Decodable { let tunnelState: String? }
        let hardwareProperties: Hardware
        let deviceProperties: Properties
        let connectionProperties: Connection?
      }
      let result: Result
    }
    let file = FileManager.default.temporaryDirectory.appending(path: "xct-devices-\(UUID().uuidString).json")
    defer { try? FileManager.default.removeItem(at: file) }
    _ = try Shell.capture(["devicectl", "list", "devices", "--quiet", "--json-output", file.path])
    return try JSONDecoder().decode(Output.self, from: Data(contentsOf: file)).result.devices.compactMap { device in
      guard let udid = device.hardwareProperties.udid, let platform = device.hardwareProperties.platform else {
        return nil
      }
      return Entry(
        udid: udid, name: device.deviceProperties.name ?? udid, platform: platform,
        connected: device.connectionProperties?.tunnelState == "connected")
    }
  }
}
