import type AgentSkill from '@xct/application/responses/AgentSkill'
import agentNames from '#cli/skill/agentNames'
import shortenHome from '#cli/skill/shortenHome'

/** `xct skill status`: a line per agent, whether it is on this Mac, its skill's state and directory, then what to run. */
export default function formatAgentSkills(agentSkills: ReadonlyArray<AgentSkill>, home: string) {
  const rows = agentSkills.map(agentSkill => ({
    ...agentSkill,
    label: `${agentNames[agentSkill.agent]} (${agentSkill.found ? 'found' : 'not found'})`,
  }))
  const width = Math.max(...rows.map(({ label }) => label.length))
  const toSetUp = agentSkills.some(
    ({ found, state }) => found && (state === 'missing' || state === 'outdated'),
  )
  const foreign = agentSkills.some(({ state }) => state === 'foreign')
  return [
    ...rows.map(
      ({ label, state, directory }) =>
        `${label.padEnd(width)}  ${state.padEnd(8)}  ${shortenHome(directory, home)}`,
    ),
    ...(toSetUp ? ['', 'Run "xct skill setup" to install or update the skill.'] : []),
    ...(foreign
      ? [
          '',
          'A foreign skill is named xct, but xct did not install it; "xct skill setup --force" replaces it.',
        ]
      : []),
  ].join('\n')
}
