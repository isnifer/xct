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
  /// missing. Simulators with other names belong to someone else and are never taken. Copy 2 and on are the same
  /// simulator with the number after its name ("Team iPad 2"), for when another process uses the first.
  public func choose(platform: Platform, model: String, os: String?, simulator: String?, copy: Int = 1) throws -> Choice {
    let candidates = runtimes.filter { runtime in
      runtime.isAvailable && runtime.platform == platform.rawValue
        && (os.map { runtime.version == $0 || runtime.version.hasPrefix($0 + ".") } ?? true)
    }.sorted { $0.version.compare($1.version, options: .numeric) == .orderedDescending }
    guard !candidates.isEmpty else {
      let installed = runtimes.filter { $0.isAvailable && $0.platform == platform.rawValue }.map(\.version)
      throw XctError.configuration(
        "no \(platform.rawValue)\(os.map { " " + $0 } ?? "") simulator runtime is installed"
          + (installed.isEmpty
            ? "" : "; installed: \(installed.joined(separator: ", "))")
          + (os.map { "; install it with xcodebuild -downloadPlatform \(platform.rawValue) -buildVersion \($0), or set os to an installed one" }
            ?? "; install one with xcodebuild -downloadPlatform \(platform.rawValue)"))
    }
    guard
      let (runtime, type) = candidates.lazy.compactMap({ runtime in
        runtime.supportedDeviceTypes.first { $0.name == model }.map { (runtime, $0) }
      }).first
    else {
      let models = Set(candidates.flatMap { $0.supportedDeviceTypes.map(\.name) }).sorted()
      throw XctError.configuration(
        "no \(platform.rawValue)\(os.map { " " + $0 } ?? "") runtime has the model \"\(model)\"; set model to one of: "
          + models.joined(separator: ", "))
    }
    let runtimeName = "\(platform.rawValue) \(runtime.version)"
    let name = copy == 1 ? simulator ?? model : "\(simulator ?? model) \(copy)"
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
  /// Why the run is on a copy of the simulator rather than the simulator itself.
  public var copyNote: String? = nil

  static func copyNote(copy: Int, simulator: String, name: String) -> String? {
    copy == 1
      ? nil
      : "\(simulator) is in use (another xct holds it, or something booted it outside xct): testing on its copy \(name), "
        + "which has only the settings of \(XctConfig.fileName), not ones changed by hand"
  }

  /// `taken`: simulators other workers of this run already test on; xct takes the next copy.
  public static func resolve(_ device: Device, taken: Set<String> = []) throws -> Destination {
    switch device.kind {
    case .mac:
      return Destination(argument: "platform=macOS", label: "\(device.name) · macOS", simulatorToShutDown: nil)
    case .physical(let udid):
      return Destination(
        argument: "id=\(udid)", label: "\(device.name) · physical \(device.platform.rawValue) device", simulatorToShutDown: nil)
    case .simulator(let model, let os, let simulator, let settings):
      let catalog = try SimulatorCatalog.load()
      // A simulator another xct holds, or one booted outside xct (Xcode, a script), is in use: take the next copy.
      for copy in 1... {
        let choice = try catalog.choose(platform: device.platform, model: model, os: os, simulator: simulator, copy: copy)
        switch choice {
        case .existing(let udid, let name, let runtime, let booted):
          // This process booted it for an earlier run: still ours. One an xct took and nobody holds now was left booted
          // by an xct that was killed: ours too.
          let ours = Locks.holds("simulator \(udid)")
          let leftBehind = booted && !ours && Locks.isLeftBehind(udid)
          let free = (!booted || leftBehind) && Locks.acquire("simulator \(udid)")
          guard !taken.contains(udid), ours || free else { continue }
          Locks.markTaken(udid)
          // The killed xct may have left a test session on it: start it again clean.
          if leftBehind { _ = try? Shell.capture(["simctl", "shutdown", udid]) }
          do { try settings.apply(to: udid, booted: booted && !leftBehind) } catch {
            _ = try? Shell.capture(["simctl", "shutdown", udid])
            throw error
          }
          return Destination(
            argument: "id=\(udid)", label: "\(device.name) · \(name) · \(runtime)", simulatorToShutDown: udid,
            copyNote: taken.isEmpty ? copyNote(copy: copy, simulator: simulator ?? model, name: name) : nil)
        case .create(let name, let deviceType, let runtime, let runtimeName):
          // Two processes may reach the same missing copy: the one holding its name creates it.
          guard Locks.acquire("new simulator \(runtime) \(name)") else { continue }
          let udid = String(decoding: try Shell.capture(["simctl", "create", name, deviceType, runtime]), as: UTF8.self)
            .trimmingCharacters(in: .whitespacesAndNewlines)
          _ = Locks.acquire("simulator \(udid)")
          Locks.markTaken(udid)
          do { try settings.apply(to: udid, booted: false) } catch {
            _ = try? Shell.capture(["simctl", "shutdown", udid])
            throw error
          }
          return Destination(
            argument: "id=\(udid)", label: "\(device.name) · \(name) · \(runtimeName)", simulatorToShutDown: udid,
            copyNote: taken.isEmpty ? copyNote(copy: copy, simulator: simulator ?? model, name: name) : nil)
        }
      }
      fatalError("unreachable: the copies never run out")
    }
  }
}
