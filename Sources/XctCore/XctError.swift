import Foundation

public enum XctError: Error, Equatable, CustomStringConvertible {
  /// xct.json or a command line option names something that does not exist or does not fit.
  case configuration(String)
  /// A tool (xcodebuild, simctl) failed before any test could run.
  case tool(command: String, status: Int32, output: String)
  /// A tool wrote output xct does not understand.
  case unexpectedOutput(String)

  public var description: String {
    switch self {
    case .configuration(let message): message
    case .tool(let command, let status, let output):
      "\(command) exited with \(status)" + (output.isEmpty ? "" : ":\n\(output)")
    case .unexpectedOutput(let what): "xcodebuild wrote \(what); please report it with your Xcode version"
    }
  }
}
