import * as Schema from 'effect/Schema'
import CodingAgent from '#application/skill/CodingAgent'

/**
 * xct's skill as one agent reads it, from `directory`: `missing`, `current` as this xct installs it, `outdated` from an
 * older xct or edited since, or `foreign`, a skill named xct that xct did not install.
 */
const AgentSkill = Schema.Struct({
  agent: CodingAgent,
  found: Schema.Boolean,
  directory: Schema.String,
  state: Schema.Literals(['missing', 'current', 'outdated', 'foreign']),
})
type AgentSkill = typeof AgentSkill.Type

export default AgentSkill
