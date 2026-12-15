import Foundation

// Fills the known simulator models and runtime versions of schema/xct.config.schema.json from the Xcode of this Mac:
// `mise run schema:suggestions` before a release. They are completion suggestions only; `xct doctor` checks the
// configuration against each Mac.

struct Catalog: Decodable {
  struct DeviceType: Decodable { let name: String }
  struct Runtime: Decodable {
    let version: String
    let isAvailable: Bool
  }
  let devicetypes: [DeviceType]
  let runtimes: [Runtime]
}

let process = Process()
process.executableURL = URL(fileURLWithPath: "/usr/bin/xcrun")
process.arguments = ["simctl", "list", "-j", "devicetypes", "runtimes"]
let pipe = Pipe()
process.standardOutput = pipe
try process.run()
let output = pipe.fileHandleForReading.readDataToEndOfFile()
process.waitUntilExit()
guard process.terminationStatus == 0 else { fatalError("xcrun simctl list exited with \(process.terminationStatus)") }
let catalog = try JSONDecoder().decode(Catalog.self, from: output)

let models = Set(catalog.devicetypes.map(\.name)).sorted()
// A runtime offers its major version and its major.minor version: "27" and "27.2".
let versions = Set(
  catalog.runtimes.filter(\.isAvailable).flatMap { runtime -> [String] in
    let parts = runtime.version.split(separator: ".")
    return [String(parts[0]), parts.prefix(2).joined(separator: ".")]
  }
).sorted { $0.compare($1, options: .numeric) == .orderedAscending }

let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  .deletingLastPathComponent().appending(path: "schema/xct.config.schema.json")
var schema = try String(contentsOf: file, encoding: .utf8)

/// Replaces the enum after `"title": "<title>",` with one value per line, keeping the file's own formatting.
@MainActor func fill(_ title: String, with values: [String]) throws {
  let pattern = try Regex(#"("title": "\#(title)",\s*"enum": )\[[^\]]*\]"#)
  guard let match = schema.firstMatch(of: pattern) else { fatalError("no \(title) in the schema") }
  let prefix = String(schema[match.range].prefix { $0 != "[" })
  let indent = String(schema[schema[..<match.range.lowerBound].lastIndex(of: "\n").map { schema.index(after: $0) }!..<match.range.lowerBound])
  let items = try values.map { String(decoding: try JSONEncoder().encode($0), as: UTF8.self) }
  let list = "[\n" + items.map { indent + "  " + $0 }.joined(separator: ",\n") + "\n" + indent + "]"
  schema.replaceSubrange(match.range, with: prefix + list)
}

try fill("Known models", with: models)
try fill("Known versions", with: versions)
try schema.write(to: file, atomically: true, encoding: .utf8)
print("\(models.count) models, \(versions.count) versions")
