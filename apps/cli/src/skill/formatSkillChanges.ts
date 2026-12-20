import type SkillChange from '@xct/application/responses/SkillChange'
import agentNames from '#cli/skill/agentNames'
import shortenHome from '#cli/skill/shortenHome'

/** `xct skill setup` and `remove`: a line per skill directory, what changed there and the agents that read it. */
export default function formatSkillChanges(changes: ReadonlyArray<SkillChange>, home: string) {
  return changes
    .map(
      ({ change, directory, agents }) =>
        `${change.padEnd(9)}  ${shortenHome(directory, home)}  ${
          agents.length === 0
            ? 'no agent found: the directory most agents read'
            : agents.map(agent => agentNames[agent]).join(', ')
        }`,
    )
    .join('\n')
}
