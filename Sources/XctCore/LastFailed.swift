import Foundation

/// The tests that failed in the last runs of a run on a device, for `--last-failed`.
public enum LastFailed {
  public static func file(root: URL, run: String, device: String) -> URL {
    Runner.artifactsDirectory(root: root, run: "last-failed").appending(path: "\(run)-\(device).json")
  }

  public static func load(of file: URL) -> [String] {
    (try? JSONDecoder().decode([String].self, from: Data(contentsOf: file))) ?? []
  }

  /// Keeps the failures of earlier runs for the tests this one did not run.
  static func save(_ tests: [TestResult], of file: URL) {
    let ran = Set(tests.map(\.id))
    let failed = load(of: file).filter { !ran.contains($0) } + tests.filter { $0.status == .failed }.map(\.id)
    try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    try? JSONEncoder().encode(failed).write(to: file)
  }
}
