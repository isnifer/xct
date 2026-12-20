import * as Schema from 'effect/Schema'
import CodingAgent from '#application/skill/CodingAgent'

/**
 * What `xct skill setup` or `remove` did to xct's skill in `directory`, which `agents` read: `created`, `updated`,
 * `unchanged`, `removed`, or `kept`, a skill named xct that xct did not install.
 */
const SkillChange = Schema.Struct({
  directory: Schema.String,
  agents: Schema.Array(CodingAgent),
  change: Schema.Literals(['created', 'updated', 'unchanged', 'removed', 'kept']),
})
type SkillChange = typeof SkillChange.Type

export default SkillChange
