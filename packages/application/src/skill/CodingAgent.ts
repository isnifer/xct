import * as Schema from 'effect/Schema'

/** A coding agent xct installs its skill into: Claude Code, Codex, OpenCode or Pi. */
const CodingAgent = Schema.Literals(['claude', 'codex', 'opencode', 'pi'])
type CodingAgent = typeof CodingAgent.Type

export default CodingAgent
