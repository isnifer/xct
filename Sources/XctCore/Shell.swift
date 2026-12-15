import Foundation

enum Shell {
  /// Runs `xcrun <arguments>` to the end and returns its standard output; a failure throws with its error output.
  static func capture(_ arguments: [String], in directory: URL? = nil) throws -> Data {
    try run("/usr/bin/xcrun", arguments, in: directory)
  }

  /// Runs a tool to the end and returns its standard output; a failure throws with its error output.
  static func run(_ executable: String, _ arguments: [String], in directory: URL? = nil) throws -> Data {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: executable)
    process.arguments = arguments
    process.currentDirectoryURL = directory
    let output = Pipe()
    let errors = Pipe()
    process.standardOutput = output
    process.standardError = errors
    process.standardInput = FileHandle.nullDevice
    try process.run()
    // Both pipes are drained at once: a tool that fills one pipe blocks until someone reads it.
    let errorOutput = ErrorOutput()
    let group = DispatchGroup()
    DispatchQueue.global().async(group: group) { errorOutput.data = errors.fileHandleForReading.readDataToEndOfFile() }
    let data = output.fileHandleForReading.readDataToEndOfFile()
    group.wait()
    process.waitUntilExit()
    guard process.terminationStatus == 0 else {
      throw XctError.tool(
        command: ([URL(fileURLWithPath: executable).lastPathComponent] + arguments.prefix(2)).joined(separator: " "), status: process.terminationStatus,
        output: String(decoding: errorOutput.data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines))
    }
    return data
  }
}

/// Written by one reader before `group.wait()` returns, read only after it.
private final class ErrorOutput: @unchecked Sendable {
  var data = Data()
}
