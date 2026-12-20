import type CodingAgent from '@xct/application/skill/CodingAgent'

/** Each coding agent as its makers name it. */
const agentNames: Record<CodingAgent, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  pi: 'Pi',
}

export default agentNames
