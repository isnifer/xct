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

  /// The simulator a device of the configuration tests on, on the newest runtime of the platform that matches `os` and
  /// has the model: the one named `simulator`, else the one named like the model (as Xcode names its own), created when
  /// missing. Simulators with other names belong to someone else and are never taken.
  public func choose(platform: Platform, model: String, os: String?, simulator: String?) throws -> Choice {
    let candidates = runtimes.filter { runtime in
      runtime.isAvailable && runtime.platform == platform.rawValue
        && (os.map { runtime.version == $0 || runtime.version.hasPrefix($0 + ".") } ?? true)
    }.sorted { $0.version.compare($1.version, options: .numeric) == .orderedDescending }
    guard !candidates.isEmpty else {
      let installed = runtimes.filter { $0.isAvailable && $0.platform == platform.rawValue }.map(\.version)
      throw XctError.configuration(
        "no \(platform.rawValue)\(os.map { " " + $0 } ?? "") simulator runtime is installed"
          + (installed.isEmpty
            ? "; install one in Xcode > Settings > Components" : "; installed: \(installed.joined(separator: ", "))"))
    }
    guard
      let (runtime, type) = candidates.lazy.compactMap({ runtime in
        runtime.supportedDeviceTypes.first { $0.name == model }.map { (runtime, $0) }
      }).first
    else {
      let models = Set(candidates.flatMap { $0.supportedDeviceTypes.map(\.name) }).sorted()
      throw XctError.configuration(
        "no \(platform.rawValue)\(os.map { " " + $0 } ?? "") runtime has the model \"\(model)\"; models: "
          + models.joined(separator: ", "))
    }
    let runtimeName = "\(platform.rawValue) \(runtime.version)"
    let name = simulator ?? model
    guard
      let found = (devices[runtime.identifier] ?? []).first(where: {
        $0.isAvailable && $0.name == name && $0.deviceTypeIdentifier == type.identifier
      })
    else {
      return .create(name: name, deviceType: type.identifier, runtime: runtime.identifier, runtimeName: runtimeName)
    }
    return .existing(udid: found.udid, name: found.name, runtime: runtimeName, booted: found.state == "Booted")
  }
}

/// Where a run tests, as xcodebuild's `-destination` takes it.
public struct Destination: Sendable {
  public let argument: String
  public let label: String
  /// A simulator xct booted: shut down when xct ends.
  public let simulatorToShutDown: String?

  public static func resolve(_ device: Device) throws -> Destination {
    switch device.kind {
    case .mac:
      return Destination(argument: "platform=macOS", label: "\(device.name) · macOS", simulatorToShutDown: nil)
    case .physical(let udid):
      return Destination(
        argument: "id=\(udid)", label: "\(device.name) · physical \(device.platform.rawValue) device", simulatorToShutDown: nil)
    case .simulator(let model, let os, let simulator, let settings):
      switch try SimulatorCatalog.load().choose(platform: device.platform, model: model, os: os, simulator: simulator) {
      case .existing(let udid, let name, let runtime, let booted):
        do { try settings.apply(to: udid, booted: booted) } catch {
          if !booted { _ = try? Shell.capture(["simctl", "shutdown", udid]) }
          throw error
        }
        return Destination(
          argument: "id=\(udid)", label: "\(device.name) · \(name) · \(runtime)", simulatorToShutDown: booted ? nil : udid)
      case .create(let name, let deviceType, let runtime, let runtimeName):
        let udid = String(decoding: try Shell.capture(["simctl", "create", name, deviceType, runtime]), as: UTF8.self)
          .trimmingCharacters(in: .whitespacesAndNewlines)
        do { try settings.apply(to: udid, booted: false) } catch {
          _ = try? Shell.capture(["simctl", "shutdown", udid])
          throw error
        }
        return Destination(
          argument: "id=\(udid)", label: "\(device.name) · \(name) · \(runtimeName)", simulatorToShutDown: udid)
      }
    }
  }
}
