import Foundation

public enum XctError: Error, Equatable, CustomStringConvertible {
  /// The command line or the machine does not fit the configuration: an unknown run, a missing runtime.
  case configuration(String)
  /// xct.config.json breaks its schema or names what it does not define.
  case invalidConfiguration(file: String, problems: [ConfigProblem])
  /// A tool (xcodebuild, simctl) failed before any test could run.
  case tool(command: String, status: Int32, output: String)
  /// A tool wrote output xct does not understand.
  case unexpectedOutput(String)

  public var description: String {
    switch self {
    case .configuration(let message): message
    case .invalidConfiguration(let file, let problems):
      "\(file):\n" + problems.map { "  \($0)" }.joined(separator: "\n") + "\nxct doctor checks the whole configuration"
    case .tool(let command, let status, let output):
      "\(command) exited with \(status)" + (output.isEmpty ? "" : ":\n\(output)")
    case .unexpectedOutput(let what): "xcodebuild wrote \(what), which xct does not know; report it with the Xcode version at https://github.com/isnifer/xct/issues"
    }
  }
}
