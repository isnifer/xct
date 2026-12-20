import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type SkillFileInaccessible from '#application/errors/SkillFileInaccessible'
import type CodingAgent from '#application/skill/CodingAgent'

/**
 * The coding agents xct knows and their skills. `locate` gives them in the order of `CodingAgent`, whether each is on
 * this Mac and the directory it reads skills from, and `shared`, the skill directory most agents read. `readSkill`
 * gives the `SKILL.md` of a skill's directory, or null when it has none; `writeSkill` writes it, creating the
 * directory; `removeSkill` removes it, and the directory once it is empty.
 */
export default class CodingAgents extends Context.Service<
  CodingAgents,
  {
    readonly locate: Effect.Effect<{
      readonly agents: ReadonlyArray<{
        readonly agent: CodingAgent
        readonly found: boolean
        readonly skills: string
      }>
      readonly shared: string
    }>
    readonly readSkill: (directory: string) => Effect.Effect<string | null, SkillFileInaccessible>
    readonly writeSkill: (
      directory: string,
      content: string,
    ) => Effect.Effect<void, SkillFileInaccessible>
    readonly removeSkill: (directory: string) => Effect.Effect<void, SkillFileInaccessible>
  }
>()('@xct/application/ports/CodingAgents') {}
