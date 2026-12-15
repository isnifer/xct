import Foundation

/// `xct init`: asks which projects, schemes and devices to test, then writes xct.config.json. Questions go through
/// `ask`, which returns nil when the answers run out.
public struct Wizard {
  let directory: URL
  let say: (String) -> Void
  let ask: (String) -> String?

  public init(directory: URL, say: @escaping (String) -> Void, ask: @escaping (String) -> String?) {
    self.directory = directory
    self.say = say
    self.ask = ask
  }

  /// A project, workspace or Swift package found under the directory, its path relative to it.
  struct Container: Equatable {
    enum Kind: String { case workspace, project, package }
    let kind: Kind
    let path: String

    var arguments: [String] {
      switch kind {
      case .workspace: ["-workspace", path]
      case .project: ["-project", path]
      case .package: []
      }
    }
  }

  /// The configuration as written, keys in the order a reader expects.
  public func run() throws -> String {
    let containers = Self.containers(in: directory)
    guard !containers.isEmpty else {
      throw XctError.configuration(
        "no Xcode project, workspace or Package.swift in \(directory.path) or the two levels below it: run xct init where the tests are")
    }
    let chosenContainers = try pick(
      "Test which?", containers.map { "\($0.path == "." ? "this directory" : $0.path) (\($0.kind.rawValue))" })
      .map { containers[$0] }

    var runs: [(name: String, container: Container, scheme: String)] = []
    for container in chosenContainers {
      let directory = container.kind == .package ? self.directory.appending(path: container.path) : self.directory
      let schemes = try Schemes.list(container: container.arguments, directory: directory)
      let tested: [String]
      if schemes.count == 1 {
        tested = schemes
      } else if let package = schemes.first(where: { $0.hasSuffix("-Package") }), container.kind == .package {
        // The scheme of a package that tests every target.
        tested = [package]
      } else if schemes.isEmpty {
        throw XctError.configuration("\(container.path) has no scheme: open it in Xcode once, or share a scheme")
      } else {
        tested = try pick("Which schemes of \(container.path)?", schemes).map { schemes[$0] }
      }
      for scheme in tested {
        var name = Self.slug(scheme.hasSuffix("-Package") ? String(scheme.dropLast("-Package".count)) : scheme)
        while runs.contains(where: { $0.name == name }) { name += "-2" }
        runs.append((name, container, scheme))
      }
    }

    let catalog = try SimulatorCatalog.load()
    let platforms = Platform.allCases
    let chosenPlatforms = try pick(
      "Test on?", platforms.map { $0 == .macOS ? "this Mac" : "\($0.rawValue) simulator" }
    ).map { platforms[$0] }
    var devices: [(name: String, platform: Platform, model: String?, os: String?)] = []
    for platform in chosenPlatforms where platform != .macOS {
      let runtimes = catalog.runtimes.filter { $0.isAvailable && $0.platform == platform.rawValue }
        .sorted { $0.version.compare($1.version, options: .numeric) == .orderedDescending }
      guard let newest = runtimes.first else {
        throw XctError.configuration(
          "no \(platform.rawValue) simulator runtime is installed; install one with xcodebuild -downloadPlatform \(platform.rawValue)")
      }
      let versions = runtimes.map(\.version)
      let os =
        versions.count == 1
        ? newest.version : versions[try pick("Which \(platform.rawValue) version?", versions, one: true)[0]]
      let models = (runtimes.first { $0.version == os } ?? newest).supportedDeviceTypes.map(\.name)
      for index in try pick("Which \(platform.rawValue) models?", models) {
        var name = Self.slug(models[index])
        while devices.contains(where: { $0.name == name }) || name == "mac" { name += "-2" }
        devices.append((name, platform, models[index], os))
      }
    }
    if chosenPlatforms.contains(.macOS) { devices.insert(("mac", .macOS, nil, nil), at: 0) }

    let deviceNames = devices.map(\.name)
    let runDevices = try runs.map { run in
      deviceNames.count == 1
        ? deviceNames : try pick("Devices for the run \(run.name)?", deviceNames).map { deviceNames[$0] }
    }

    var root: [(String, JSON)] = [
      ("$schema", .string("https://raw.githubusercontent.com/isnifer/xct/master/schema/xct.config.schema.json"))
    ]
    if chosenPlatforms.contains(.macOS) { root.append(("macs", .object([("mac", .object([]))]))) }
    let simulators = devices.filter { $0.platform != .macOS }
    if !simulators.isEmpty {
      root.append(
        (
          "simulators",
          .object(
            simulators.map { device in
              (
                device.name,
                .object([
                  ("platform", .string(device.platform.rawValue)), ("model", .string(device.model!)),
                  ("os", .string(device.os!)),
                ])
              )
            })
        ))
    }
    root.append(
      (
        "runs",
        .array(
          zip(runs, runDevices).map { run, devices in
            var fields: [(String, JSON)] = [("name", .string(run.name))]
            if run.container.kind != .package || run.container.path != "." {
              fields.append((run.container.kind.rawValue, .string(run.container.path)))
            }
            fields.append(("scheme", .string(run.scheme)))
            fields.append(("devices", .array(devices.map(JSON.string))))
            return .object(fields)
          })
      ))
    return JSON.object(root).render() + "\n"
  }

  /// Numbers, separated by commas or spaces; Enter takes every choice unless `one` asks for one.
  private func pick(_ question: String, _ choices: [String], one: Bool = false) throws -> [Int] {
    say("\n\(question)")
    for (index, choice) in choices.enumerated() { say("  \(index + 1)) \(choice)") }
    while true {
      guard let answer = ask(one ? "number: " : "numbers, or Enter for all: ") else {
        throw XctError.configuration("xct init ran out of answers on standard input")
      }
      let parts = answer.split(whereSeparator: { $0 == "," || $0 == " " })
      if parts.isEmpty, !one { return Array(choices.indices) }
      let numbers = parts.compactMap { Int($0) }
      if !numbers.isEmpty, numbers.count == parts.count, numbers.allSatisfy({ (1...choices.count).contains($0) }),
        !one || numbers.count == 1
      {
        return numbers.reduce(into: [Int]()) { if !$0.contains($1 - 1) { $0.append($1 - 1) } }
      }
      say(one ? "  one number from 1 to \(choices.count)" : "  numbers from 1 to \(choices.count)")
    }
  }

  /// The projects, workspaces and packages in the directory and two levels below, outside build folders.
  static func containers(in directory: URL) -> [Container] {
    var found: [Container] = []
    func visit(_ url: URL, _ relative: String, depth: Int) {
      let names = ((try? FileManager.default.contentsOfDirectory(atPath: url.path)) ?? []).sorted()
      if names.contains("Package.swift") { found.append(Container(kind: .package, path: relative)) }
      for name in names {
        let path = relative == "." ? name : "\(relative)/\(name)"
        if name.hasSuffix(".xcworkspace") { found.append(Container(kind: .workspace, path: path)) }
        if name.hasSuffix(".xcodeproj") { found.append(Container(kind: .project, path: path)) }
      }
      guard depth < 2 else { return }
      for name in names where !name.hasPrefix(".") && !name.contains(".")
        && !["Pods", "DerivedData", "node_modules", "Carthage"].contains(name)
      {
        var isDirectory: ObjCBool = false
        let child = url.appending(path: name)
        if FileManager.default.fileExists(atPath: child.path, isDirectory: &isDirectory), isDirectory.boolValue {
          visit(child, relative == "." ? name : "\(relative)/\(name)", depth: depth + 1)
        }
      }
    }
    visit(directory, ".", depth: 0)
    return found
  }

  /// A name the configuration takes: lower case letters, digits and dashes.
  static func slug(_ text: String) -> String {
    text.lowercased().map { $0.isLetter || $0.isNumber ? String($0) : "-" }.joined()
      .split(separator: "-").joined(separator: "-")
  }
}

/// JSON with its keys in the order given, two spaces deep, as the examples of the README.
enum JSON {
  case string(String)
  case array([JSON])
  case object([(String, JSON)])

  func render(_ indent: String = "") -> String {
    let inner = indent + "  "
    switch self {
    case .string(let text):
      return String(decoding: try! JSONEncoder().encode(text), as: UTF8.self).replacingOccurrences(of: "\\/", with: "/")
    case .array(let items):
      if items.allSatisfy({ if case .string = $0 { true } else { false } }) {
        return "[" + items.map { $0.render() }.joined(separator: ", ") + "]"
      }
      return items.isEmpty ? "[]" : "[\n" + items.map { inner + $0.render(inner) }.joined(separator: ",\n") + "\n\(indent)]"
    case .object(let fields):
      return fields.isEmpty
        ? "{}"
        : "{\n" + fields.map { "\(inner)\(JSON.string($0).render()): \($1.render(inner))" }.joined(separator: ",\n")
          + "\n\(indent)}"
    }
  }
}
