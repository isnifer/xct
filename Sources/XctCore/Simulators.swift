import Foundation

/// The simulators, runtimes and device types `xcrun simctl list -j devices runtimes devicetypes` reports.
public struct SimulatorCatalog: Decodable, Sendable {
  public struct DeviceType: Decodable, Sendable {
    public let name: String
    public let identifier: String
  }

  public struct Runtime: Decodable, Sendable {
    public let identifier: String
    public let platform: String
    public let version: String
    public let isAvailable: Bool
    public let supportedDeviceTypes: [DeviceType]
  }

  public struct Device: Decodable, Sendable {
    public let udid: String
    public let name: String
    public let state: String
    public let isAvailable: Bool
    public let deviceTypeIdentifier: String?
  }

  public let runtimes: [Runtime]
  public let devices: [String: [Device]]

  public static func load() throws -> SimulatorCatalog {
    try JSONDecoder().decode(
      SimulatorCatalog.self, from: Shell.capture(["simctl", "list", "-j", "devices", "runtimes", "devicetypes"]))
  }

  public enum Choice: Equatable, Sendable {
    case existing(udid: String, name: String, runtime: String, booted: Bool)
    case create(name: String, deviceType: String, runtime: String, runtimeName: String)
  }

  /// The simulator a run tests on: the named one, else one of the device type, else a booted one, else the first one of
  /// the newest runtime of the platform (or of the runtime `os` names).
  public func choose(platform: Platform, device: String?, os: String?, simulator: String?) throws -> Choice {
    let candidates = runtimes.filter { runtime in
      runtime.isAvailable && runtime.platform == platform.rawValue
        && (os.map { runtime.version == $0 || runtime.version.hasPrefix($0 + ".") } ?? true)
    }
    guard let runtime = candidates.max(by: { $0.version.compare($1.version, options: .numeric) == .orderedAscending })
    else {
      let installed = runtimes.filter { $0.isAvailable && $0.platform == platform.rawValue }.map(\.version)
      throw XctError.configuration(
        "no \(platform.rawValue) \(os ?? "") simulator runtime is installed"
          + (installed.isEmpty
            ? "; install one in Xcode > Settings > Components" : "; installed: \(installed.joined(separator: ", "))"))
    }
    let runtimeName = "\(platform.rawValue) \(runtime.version)"
    let available = (devices[runtime.identifier] ?? []).filter(\.isAvailable)
    func existing(_ device: Device) -> Choice {
      .existing(udid: device.udid, name: device.name, runtime: runtimeName, booted: device.state == "Booted")
    }
    func deviceType(named name: String) throws -> DeviceType {
      guard let type = runtime.supportedDeviceTypes.first(where: { $0.name == name }) else {
        throw XctError.configuration(
          "\(runtimeName) has no device type \"\(name)\"; it has: "
            + runtime.supportedDeviceTypes.map(\.name).joined(separator: ", "))
      }
      return type
    }

    if let simulator {
      if let found = available.first(where: { $0.name == simulator }) { return existing(found) }
      guard let device else {
        throw XctError.configuration(
          "there is no \(runtimeName) simulator named \"\(simulator)\"; set device to have xct create it")
      }
      return .create(
        name: simulator, deviceType: try deviceType(named: device).identifier, runtime: runtime.identifier,
        runtimeName: runtimeName)
    }
    if let device {
      let type = try deviceType(named: device)
      let matching = available.filter { $0.deviceTypeIdentifier == type.identifier }
      if let found = matching.first(where: { $0.state == "Booted" }) ?? matching.first { return existing(found) }
      return .create(name: device, deviceType: type.identifier, runtime: runtime.identifier, runtimeName: runtimeName)
    }
    guard let found = available.first(where: { $0.state == "Booted" }) ?? available.first else {
      throw XctError.configuration("\(runtimeName) has no simulator; set device to have xct create one")
    }
    return existing(found)
  }
}

/// Where a run tests, as xcodebuild's `-destination` takes it.
public struct Destination: Sendable {
  public let argument: String
  public let label: String
  /// A simulator xct booted: shut down when xct ends.
  public let simulatorToShutDown: String?

  public static func resolve(_ config: RunConfig) throws -> Destination {
    if let destination = config.destination {
      return Destination(argument: destination, label: destination, simulatorToShutDown: nil)
    }
    let platform = config.platform ?? .macOS
    if platform == .macOS {
      return Destination(argument: "platform=macOS", label: "macOS", simulatorToShutDown: nil)
    }
    switch try SimulatorCatalog.load().choose(
      platform: platform, device: config.device, os: config.os, simulator: config.simulator)
    {
    case .existing(let udid, let name, let runtime, let booted):
      return Destination(argument: "id=\(udid)", label: "\(name) · \(runtime)", simulatorToShutDown: booted ? nil : udid)
    case .create(let name, let deviceType, let runtime, let runtimeName):
      let udid = String(decoding: try Shell.capture(["simctl", "create", name, deviceType, runtime]), as: UTF8.self)
        .trimmingCharacters(in: .whitespacesAndNewlines)
      return Destination(argument: "id=\(udid)", label: "\(name) · \(runtimeName)", simulatorToShutDown: udid)
    }
  }
}
