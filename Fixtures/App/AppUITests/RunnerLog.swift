import Foundation

/// Lines the runner writes to a file of its own, so a later test, or one after a runner relaunch, can read them.
enum RunnerLog {
  static let file = FileManager.default.temporaryDirectory.appending(path: "runner-log.txt")

  static func append(_ line: String) {
    let lines = read() + [line]
    try? lines.joined(separator: "\n").write(to: file, atomically: true, encoding: .utf8)
  }

  static func read() -> [String] {
    ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
  }
}

/// Set once per runner process: a relaunched runner gets a new value.
let runnerProcess = UUID().uuidString
