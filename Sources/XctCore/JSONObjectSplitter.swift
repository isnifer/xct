import Foundation

/// Cuts a byte stream of concatenated JSON objects, as xcodebuild writes its result stream, into whole objects. The stream
/// is read while xcodebuild still writes it, so the last object of a read may be incomplete: it is kept until the rest
/// arrives.
public struct JSONObjectSplitter {
  private var object: [UInt8] = []
  private var depth = 0
  private var inString = false
  private var escaped = false

  public init() {}

  public mutating func feed(_ data: Data) -> [Data] {
    var objects: [Data] = []
    for byte in data {
      if depth == 0 {
        guard byte == UInt8(ascii: "{") else { continue }
        object = [byte]
        depth = 1
        continue
      }
      object.append(byte)
      if inString {
        if escaped {
          escaped = false
        } else if byte == UInt8(ascii: "\\") {
          escaped = true
        } else if byte == UInt8(ascii: "\"") {
          inString = false
        }
        continue
      }
      switch byte {
      case UInt8(ascii: "\""): inString = true
      case UInt8(ascii: "{"): depth += 1
      case UInt8(ascii: "}"):
        depth -= 1
        if depth == 0 { objects.append(Data(object)) }
      default: break
      }
    }
    return objects
  }
}
