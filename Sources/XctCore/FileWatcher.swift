import CoreServices
import Foundation
import Synchronization

/// Watches a directory tree through FSEvents and reports whether a source file changed since the last check. Build
/// output, result bundles, hidden directories and user state of Xcode are ignored, so a run does not trigger the next.
public final class FileWatcher: @unchecked Sendable {
  private let changed = Atomic<Bool>(false)
  private var stream: FSEventStreamRef?
  private let queue = DispatchQueue(label: "xct.watch")

  public init(directory: URL) throws {
    var context = FSEventStreamContext(
      version: 0, info: Unmanaged.passUnretained(self).toOpaque(), retain: nil, release: nil, copyDescription: nil)
    let callback: FSEventStreamCallback = { _, info, count, paths, _, _ in
      guard let info else { return }
      let watcher = Unmanaged<FileWatcher>.fromOpaque(info).takeUnretainedValue()
      let list = unsafeBitCast(paths, to: NSArray.self)
      for index in 0..<count {
        if let path = list[index] as? String, !FileWatcher.isIgnored(path) {
          watcher.changed.store(true, ordering: .relaxed)
          return
        }
      }
    }
    guard
      let stream = FSEventStreamCreate(
        nil, callback, &context, [directory.path] as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 0.2,
        FSEventStreamCreateFlags(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagUseCFTypes))
    else { throw XctError.configuration("cannot watch \(directory.path)") }
    self.stream = stream
    FSEventStreamSetDispatchQueue(stream, queue)
    FSEventStreamStart(stream)
  }

  deinit {
    if let stream {
      FSEventStreamStop(stream)
      FSEventStreamInvalidate(stream)
      FSEventStreamRelease(stream)
    }
  }

  /// True once after a change.
  public func consumeChange() -> Bool { changed.exchange(false, ordering: .relaxed) }

  static func isIgnored(_ path: String) -> Bool {
    path.split(separator: "/").contains { component in
      component.hasPrefix(".") || component == "DerivedData" || component == "build" || component == "xcuserdata"
        || component.hasSuffix(".xcresult")
    }
  }
}
