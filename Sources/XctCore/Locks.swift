import Foundation
import Synchronization

/// Advisory file locks an xct process holds until it exits, so two xct processes on one Mac never share a simulator or
/// a build folder: the second takes a copy of the simulator and a build folder of its own. The system drops the locks
/// of a process that crashed.
enum Locks {
  private static let held = Mutex<Set<String>>([])

  static let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    .appending(path: "xct/locks")

  /// True when this process holds the lock named `key`.
  static func holds(_ key: String) -> Bool { held.withLock { $0.contains(key) } }

  /// True when another process holds the lock named `key`.
  static func isHeldElsewhere(_ key: String) -> Bool {
    let descriptor = open(file(key).path, O_RDWR)
    guard descriptor >= 0 else { return false }
    defer { close(descriptor) }
    return flock(descriptor, LOCK_EX | LOCK_NB) != 0
  }

  /// Marks a simulator an xct tests on until that xct shuts it down: a marked one that is booted while no xct holds it
  /// was left by an xct that was killed, not booted by hand.
  static func markTaken(_ udid: String) {
    try? FileManager.default.createDirectory(at: taken, withIntermediateDirectories: true)
    FileManager.default.createFile(atPath: taken.appending(path: udid).path, contents: nil)
  }

  static func unmarkTaken(_ udid: String) { try? FileManager.default.removeItem(at: taken.appending(path: udid)) }

  static func isLeftBehind(_ udid: String) -> Bool { FileManager.default.fileExists(atPath: taken.appending(path: udid).path) }

  private static let taken = directory.deletingLastPathComponent().appending(path: "taken-simulators")

  private static func file(_ key: String) -> URL {
    directory.appending(path: String(key.map { $0.isLetter || $0.isNumber ? $0 : "-" }) + ".lock")
  }

  /// Takes the lock named `key`, or says another process holds it. A lock this process already holds is taken again.
  static func acquire(_ key: String) -> Bool {
    held.withLock { held in
      if held.contains(key) { return true }
      try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      let descriptor = open(file(key).path, O_CREAT | O_RDWR, 0o644)
      guard descriptor >= 0 else { return false }
      guard flock(descriptor, LOCK_EX | LOCK_NB) == 0 else {
        close(descriptor)
        return false
      }
      // The descriptor stays open: the lock lasts as long as the process.
      held.insert(key)
      return true
    }
  }
}
