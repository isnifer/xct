import Foundation
import Synchronization

/// Ctrl-C: xcodebuild, in the same process group, gets it from the terminal and stops; xct then reports what ran and
/// exits with 130. A handler, not SIG_IGN, so xcodebuild does not inherit an ignored SIGINT.
public enum Interruption {
  static let flag = Atomic<Bool>(false)

  public static func install() {
    signal(SIGINT) { _ in Interruption.flag.store(true, ordering: .relaxed) }
    signal(SIGTERM) { _ in Interruption.flag.store(true, ordering: .relaxed) }
  }

  public static var isRequested: Bool { flag.load(ordering: .relaxed) }
}

enum Xcodebuild {
  struct Invocation {
    let arguments: [String]
    let directory: URL
    let log: URL
    /// Variables for the test runner; xcodebuild hands `TEST_RUNNER_<name>` to the tests as `<name>`.
    var testEnvironment: [String: String] = [:]
  }

  /// Runs xcodebuild with its whole output in the log, feeding the live result stream to `onEvent`; `onEvent` returns
  /// true to stop the run (`--bail`).
  static func run(
    _ invocation: Invocation, stream: URL? = nil, warn: (String) -> Void = { _ in },
    onEvent: (StreamEvent) -> Bool = { _ in false }
  ) throws -> Int32 {
    var arguments = ["xcodebuild"] + invocation.arguments
    var streamFile: FileHandle?
    if let stream {
      FileManager.default.createFile(atPath: stream.path, contents: nil)
      streamFile = try FileHandle(forReadingFrom: stream)
      arguments += ["-resultStreamPath", stream.path]
    }
    FileManager.default.createFile(atPath: invocation.log.path, contents: nil)
    let log = try FileHandle(forWritingTo: invocation.log)
    defer { try? log.close() }

    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/xcrun")
    process.arguments = arguments
    process.currentDirectoryURL = invocation.directory
    process.environment = ProcessInfo.processInfo.environment.merging(
      invocation.testEnvironment.map { ("TEST_RUNNER_\($0.key)", $0.value) }, uniquingKeysWith: { $1 })
    process.standardOutput = log
    process.standardError = log
    process.standardInput = FileHandle.nullDevice
    try process.run()

    var splitter = JSONObjectSplitter()
    var streamReadable = true
    var stopped = false
    func readStream() {
      guard streamReadable, let data = try? streamFile?.readToEnd(), !data.isEmpty else { return }
      for object in splitter.feed(data) {
        do {
          if try onEvent(StreamEvent.decode(object)), !stopped {
            stopped = true
            process.interrupt()
          }
        } catch {
          streamReadable = false
          warn("live progress is off: \(error); the final report is not affected")
          return
        }
      }
    }
    while process.isRunning {
      readStream()
      if Interruption.isRequested, !stopped {
        stopped = true
        process.interrupt()
      }
      usleep(100_000)
    }
    readStream()
    try? streamFile?.close()
    return process.terminationStatus
  }

  /// What xcodebuild itself reports when it refuses to run or a test session dies: `xcodebuild: error: …` lines and the
  /// lines under `Testing failed:`.
  static func errors(inLog log: URL) -> [Issue] {
    guard let text = try? String(contentsOf: log, encoding: .utf8) else { return [] }
    var issues: [Issue] = []
    var inTestingFailed = false
    for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
      if line.hasPrefix("xcodebuild: error: ") {
        issues.append(Issue(message: String(line.dropFirst("xcodebuild: error: ".count))))
      } else if line == "Testing failed:" {
        inTestingFailed = true
      } else if inTestingFailed, line.hasPrefix("\t") {
        issues.append(Issue(message: line.trimmingCharacters(in: .whitespaces)))
      } else {
        inTestingFailed = false
      }
    }
    var seen = Set<String>()
    return issues.filter { seen.insert($0.message).inserted }
  }
}
