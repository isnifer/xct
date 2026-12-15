import Foundation

/// The durations of tests in the last runs, by identifier: how xct splits the suites between workers.
enum Timings {
  static func load(of file: URL) -> [String: Double] {
    (try? JSONDecoder().decode([String: Double].self, from: Data(contentsOf: file))) ?? [:]
  }

  /// Keeps the durations of earlier runs for the tests this one did not run.
  static func save(_ tests: [TestResult], of file: URL) {
    var durations = load(of: file)
    for test in tests where test.status != .skipped { durations[test.id] = test.duration }
    try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    try? JSONEncoder().encode(durations).write(to: file)
  }
}
