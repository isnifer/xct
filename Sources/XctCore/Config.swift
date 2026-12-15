import Foundation

public enum Platform: String, CaseIterable, Codable, Sendable {
  case macOS, iOS, tvOS, watchOS, visionOS

  public init(parsing text: String) throws {
    guard let platform = Platform.allCases.first(where: { $0.rawValue.lowercased() == text.lowercased() }) else {
      throw XctError.configuration(
        "unknown platform \(text); use one of \(Platform.allCases.map(\.rawValue).joined(separator: ", "))")
    }
    self = platform
  }
}

/// One scheme on one destination: an entry of `runs` in xct.json, or the command line options when there is no xct.json.
public struct RunConfig: Equatable, Sendable {
  public var name: String?
  public var project: String?
  public var workspace: String?
  /// The directory of a Swift package or of the project, relative to xct.json; xcodebuild runs there.
  public var directory: String?
  public var scheme: String?
  public var platform: Platform?
  /// A device type, e.g. `iPhone 17 Pro`.
  public var device: String?
  /// A runtime version, e.g. `18.3`; the newest installed runtime of the platform when missing.
  public var os: String?
  /// The name of a simulator of its own, created from `device` and `os` when missing.
  public var simulator: String?
  /// A raw `-destination`, e.g. `platform=tvOS,id=<udid>` for a real device; wins over platform, device, os and simulator.
  public var destination: String?
  public var xcodebuildArgs: [String]

  public init(
    name: String? = nil, project: String? = nil, workspace: String? = nil, directory: String? = nil,
    scheme: String? = nil, platform: Platform? = nil, device: String? = nil, os: String? = nil,
    simulator: String? = nil, destination: String? = nil, xcodebuildArgs: [String] = []
  ) {
    self.name = name
    self.project = project
    self.workspace = workspace
    self.directory = directory
    self.scheme = scheme
    self.platform = platform
    self.device = device
    self.os = os
    self.simulator = simulator
    self.destination = destination
    self.xcodebuildArgs = xcodebuildArgs
  }

  /// The command line wins over xct.json, field by field; xcodebuild arguments add up.
  public func overridden(by options: RunConfig) -> RunConfig {
    RunConfig(
      name: name,
      project: options.project ?? project,
      workspace: options.workspace ?? workspace,
      directory: options.directory ?? directory,
      scheme: options.scheme ?? scheme,
      platform: options.platform ?? platform,
      device: options.device ?? device,
      os: options.os ?? os,
      simulator: options.simulator ?? simulator,
      destination: options.destination ?? destination,
      xcodebuildArgs: xcodebuildArgs + options.xcodebuildArgs)
  }
}

public struct ConfigFile: Sendable {
  public static let fileName = "xct.json"

  public let directory: URL
  public let runs: [RunConfig]

  /// The nearest xct.json in `start` or a directory above it.
  public static func find(from start: URL) throws -> ConfigFile? {
    var directory = start.standardizedFileURL
    while true {
      let file = directory.appending(path: fileName)
      if FileManager.default.fileExists(atPath: file.path) {
        return try parse(Data(contentsOf: file), directory: directory)
      }
      let parent = directory.deletingLastPathComponent()
      if parent.path == directory.path { return nil }
      directory = parent
    }
  }

  static let runKeys: Set<String> = [
    "name", "project", "workspace", "directory", "scheme", "platform", "device", "os", "simulator", "destination",
    "xcodebuildArgs",
  ]

  public static func parse(_ data: Data, directory: URL) throws -> ConfigFile {
    let json: Any
    do { json = try JSONSerialization.jsonObject(with: data) } catch {
      throw XctError.configuration("\(fileName) is not valid JSON: \(error.localizedDescription)")
    }
    guard let root = json as? [String: Any], let entries = root["runs"] as? [[String: Any]], !entries.isEmpty,
      root.keys.allSatisfy({ $0 == "runs" || $0 == "$schema" })
    else {
      throw XctError.configuration("\(fileName) must be an object with a non-empty array \"runs\"")
    }
    let runs = try entries.enumerated().map { index, entry in
      let place = "\(fileName): runs[\(index)]"
      if let unknown = entry.keys.sorted().first(where: { !runKeys.contains($0) }) {
        throw XctError.configuration("\(place) has an unknown key \"\(unknown)\"")
      }
      func string(_ key: String) throws -> String? {
        guard let value = entry[key] else { return nil }
        guard let text = value as? String else { throw XctError.configuration("\(place).\(key) must be a string") }
        return text
      }
      guard let name = try string("name") else { throw XctError.configuration("\(place) needs a \"name\"") }
      var arguments: [String] = []
      if let value = entry["xcodebuildArgs"] {
        guard let list = value as? [String] else {
          throw XctError.configuration("\(place).xcodebuildArgs must be an array of strings")
        }
        arguments = list
      }
      return RunConfig(
        name: name, project: try string("project"), workspace: try string("workspace"),
        directory: try string("directory"), scheme: try string("scheme"),
        platform: try string("platform").map(Platform.init(parsing:)), device: try string("device"),
        os: try string("os"), simulator: try string("simulator"), destination: try string("destination"),
        xcodebuildArgs: arguments)
    }
    let names = runs.compactMap(\.name)
    if let duplicate = names.first(where: { name in names.count { $0 == name } > 1 }) {
      throw XctError.configuration("\(fileName) has two runs named \"\(duplicate)\"")
    }
    return ConfigFile(directory: directory, runs: runs)
  }
}
