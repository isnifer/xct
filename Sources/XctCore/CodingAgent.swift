import Foundation

/// Whether an AI coding agent runs xct, so it gets the minimal report, as vitest does. The checks are std-env's
/// (https://github.com/unjs/std-env/blob/main/src/agents.ts), which vitest uses: `AI_AGENT` names one explicitly.
public enum CodingAgent {
  /// The variables whose presence names an agent.
  public static let variables = [
    "AI_AGENT", "CLAUDECODE", "CLAUDE_CODE", "REPL_ID", "GEMINI_CLI", "CODEX_SANDBOX", "CODEX_THREAD_ID", "OPENCODE",
    "AUGMENT_AGENT", "GOOSE_PROVIDER", "JUNIE_DATA", "JUNIE_SHIM_PATH", "COPILOT_AGENT", "COPILOT_CLI", "CURSOR_AGENT",
  ]

  public static func isDetected(
    in environment: [String: String] = ProcessInfo.processInfo.environment,
    standardOutputIsTerminal: Bool = isatty(STDOUT_FILENO) == 1
  ) -> Bool {
    if variables.contains(where: { environment[$0].map { !$0.isEmpty } == true }) { return true }
    if environment["PATH"]?.contains(/\.pi[\\\/]agent/) == true { return true }
    if environment["EDITOR"]?.contains("devin") == true { return true }
    return !standardOutputIsTerminal && environment["TERM_PROGRAM"]?.contains("kiro") == true
  }
}
