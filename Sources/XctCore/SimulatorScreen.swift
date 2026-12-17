import Foundation

/// A simulator's screen drawn in a terminal in the Kitty graphics protocol
/// (https://sw.kovidgoyal.net/kitty/graphics-protocol/), which Kitty, Ghostty and Rex draw: what `xct sim` shows.
public enum SimulatorScreen {
  /// The booted simulators of a device that xct tests on (several with workers), else the first booted one of the
  /// device's simulator and its copies (`Team iPad 2`): when someone else uses the simulator, xct tests on a copy.
  /// Empty while none is booted.
  public static func booted(model: String, platform: Platform, os: String?, simulator: String?) throws -> [(udid: String, name: String)] {
    let booted = try SimulatorCatalog.load().booted(platform: platform, model: model, os: os, simulator: simulator)
    let tested = booted.filter { Locks.isHeldElsewhere("simulator \($0.udid)") }
    return tested.isEmpty ? Array(booted.prefix(1)) : tested
  }

  /// The screen as a PNG, or nil when simctl does not answer in `timeout` seconds: it can hang on a simulator that is
  /// still booting.
  public static func screenshot(udid: String, to file: URL, timeout: TimeInterval = 5) throws -> Data? {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/xcrun")
    process.arguments = ["simctl", "io", udid, "screenshot", "--type=png", file.path]
    process.standardOutput = FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice
    try process.run()
    let deadline = Date().addingTimeInterval(timeout)
    while process.isRunning, Date() < deadline { usleep(50_000) }
    guard !process.isRunning else {
      process.terminate()
      return nil
    }
    return process.terminationStatus == 0 ? try Data(contentsOf: file) : nil
  }

  /// One frame: the header on the first line, the screens side by side under it in a box of `columns` × `rows` cells,
  /// each as large as its share of the width and the rows allow; `cell` is a cell's size in pixels. Replaces the last
  /// frame. `q=2` keeps the terminal from answering on standard input.
  public static func frame(screens: [Data], header: String, columns: Int, rows: Int, cell: (width: Int, height: Int)) -> String {
    let share = max(columns / max(screens.count, 1), 1)
    var text = "\u{1B}[H\u{1B}[2K\(header)"
    for (index, png) in screens.enumerated() {
      // A PNG starts with its width and height at bytes 16 and 20.
      let size = [16, 20].map { at in png.count >= at + 4 ? png[at..<at + 4].reduce(0) { $0 << 8 | Int($1) } : 0 }
      let rowsAtShare = size[0] > 0 && cell.width > 0 && cell.height > 0 ? (share * cell.width * size[1] + size[0] * cell.height - 1) / (size[0] * cell.height) : rows
      let fit = rowsAtShare <= rows ? "c=\(share)" : "r=\(rows)"
      let data = png.base64EncodedString()
      let chunks = stride(from: 0, to: data.count, by: 4096).map { start in
        let from = data.index(data.startIndex, offsetBy: start)
        return data[from..<(data.index(from, offsetBy: 4096, limitedBy: data.endIndex) ?? data.endIndex)]
      }
      text += "\u{1B}[2;\(1 + index * share)H"
      for (number, chunk) in chunks.enumerated() {
        let more = number < chunks.count - 1 ? 1 : 0
        let keys = number == 0 ? "a=T,f=100,i=\(index + 1),q=2,C=1,\(fit),m=\(more)" : "m=\(more)"
        text += "\u{1B}_G\(keys);\(chunk)\u{1B}\\"
      }
    }
    return text
  }
}

extension SimulatorCatalog {
  /// The booted ones of a device's simulator and its copies, in copy order.
  func booted(platform: Platform, model: String, os: String?, simulator: String?) throws -> [(udid: String, name: String)] {
    var booted: [(udid: String, name: String)] = []
    for copy in 1... {
      switch try choose(platform: platform, model: model, os: os, simulator: simulator, copy: copy) {
      case .existing(let udid, let name, _, true): booted.append((udid, name))
      case .existing: continue
      case .create: return booted
      }
    }
    return booted
  }
}

/// Rex panes next to the block xct runs in (`REX_BLOCK`), each showing a simulator's screen with `xct sim`: what
/// `xct watch` opens in Rex and closes when it ends.
public enum RexPanes {
  public static func openSimulators(_ devices: [String], executable: String, directory: String, anchor: String) throws -> [String] {
    var blocks: [String] = []
    for device in devices {
      struct Created: Decodable { let block_ids: [String] }
      let placement = blocks.last.map { ["-b", $0, "--split", "below"] } ?? ["-b", anchor, "--split", "right", "--ratio", "35"]
      let output = try Shell.run(
        "/usr/bin/env",
        ["rex", "split", "--focus=false", "--json", "--label", "xct sim \(device)", "-c", directory] + placement
          + ["--", executable, "sim", device])
      blocks += try JSONDecoder().decode(Created.self, from: output).block_ids
    }
    return blocks
  }

  public static func close(_ blocks: [String]) {
    guard !blocks.isEmpty else { return }
    _ = try? Shell.run("/usr/bin/env", ["rex", "block", "close"] + blocks)
  }
}
