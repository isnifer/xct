import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import type SkillFileInaccessible from '#application/errors/SkillFileInaccessible'
import CodingAgents from '#application/ports/CodingAgents'
import type AgentSkill from '#application/responses/AgentSkill'
import type SkillChange from '#application/responses/SkillChange'
import type CodingAgent from '#application/skill/CodingAgent'

/** The line that tells a skill xct installed from one a person put there. */
const INSTALLED_BY_XCT =
  '<!-- Installed by "xct skill setup". Remove it with "xct skill remove". -->'

/**
 * xct's skill, `skill` being the `SKILL.md` this xct carries, in the skill directories of the coding agents: `status`
 * of every agent; `setUp` into the agents named, else into every agent found, else into the shared directory, leaving
 * a skill named xct that xct did not install unless `force`; `remove` from the agents named, else from every agent,
 * only what xct installed. Agents that read one directory share one change.
 */
export default class ManageSkillUseCase extends Context.Service<
  ManageSkillUseCase,
  {
    readonly status: (
      skill: string,
    ) => Effect.Effect<ReadonlyArray<AgentSkill>, SkillFileInaccessible>
    readonly setUp: (request: {
      readonly skill: string
      readonly agents: ReadonlyArray<CodingAgent>
      readonly force: boolean
    }) => Effect.Effect<ReadonlyArray<SkillChange>, SkillFileInaccessible>
    readonly remove: (
      agents: ReadonlyArray<CodingAgent>,
    ) => Effect.Effect<ReadonlyArray<SkillChange>, SkillFileInaccessible>
  }
>()('@xct/application/usecases/ManageSkillUseCase') {
  static readonly layer = Layer.effect(
    ManageSkillUseCase,
    Effect.gen(function* () {
      const codingAgents = yield* CodingAgents
      const path = yield* Path.Path

      const install = (skill: string) => `${skill.trimEnd()}\n\n${INSTALLED_BY_XCT}\n`
      const stateIn = Effect.fn('ManageSkillUseCase.stateIn')(function* (
        directory: string,
        skill: string,
      ) {
        const content = yield* codingAgents.readSkill(directory)
        return content === null
          ? ('missing' as const)
          : content === install(skill)
            ? ('current' as const)
            : content.includes(INSTALLED_BY_XCT)
              ? ('outdated' as const)
              : ('foreign' as const)
      })
      const groupByDirectory = (
        agents: ReadonlyArray<{ readonly agent: CodingAgent; readonly skills: string }>,
      ) =>
        Map.groupBy(agents, ({ skills }) => path.join(skills, 'xct'))
          .entries()
          .map(([directory, readers]) => ({ directory, agents: readers.map(({ agent }) => agent) }))
          .toArray()

      return ManageSkillUseCase.of({
        status: Effect.fn('ManageSkillUseCase.status')(function* (skill) {
          const { agents } = yield* codingAgents.locate
          return yield* Effect.forEach(
            agents,
            ({ agent, found, skills }) =>
              Effect.map(stateIn(path.join(skills, 'xct'), skill), state => ({
                agent,
                found,
                directory: path.join(skills, 'xct'),
                state,
              })),
            { concurrency: 'unbounded' },
          )
        }),
        setUp: Effect.fn('ManageSkillUseCase.setUp')(function* ({ skill, agents: named, force }) {
          const { agents, shared } = yield* codingAgents.locate
          const chosen = agents.filter(({ agent, found }) =>
            named.length > 0 ? named.includes(agent) : found,
          )
          const targets =
            chosen.length > 0
              ? groupByDirectory(chosen)
              : [{ directory: path.join(shared, 'xct'), agents: [] }]
          return yield* Effect.forEach(
            targets,
            ({ directory, agents: readers }) =>
              Effect.gen(function* () {
                const state = yield* stateIn(directory, skill)
                const change =
                  state === 'current'
                    ? ('unchanged' as const)
                    : state === 'foreign' && !force
                      ? ('kept' as const)
                      : state === 'missing'
                        ? ('created' as const)
                        : ('updated' as const)
                if (change === 'created' || change === 'updated') {
                  yield* codingAgents.writeSkill(directory, install(skill))
                }
                return { directory, agents: readers, change }
              }),
            { concurrency: 'unbounded' },
          )
        }),
        remove: Effect.fn('ManageSkillUseCase.remove')(function* (named) {
          const { agents } = yield* codingAgents.locate
          const targets = groupByDirectory(
            agents.filter(({ agent }) => named.length === 0 || named.includes(agent)),
          )
          const changes = yield* Effect.forEach(
            targets,
            ({ directory, agents: readers }) =>
              Effect.gen(function* () {
                const content = yield* codingAgents.readSkill(directory)
                const installedByXct = content?.includes(INSTALLED_BY_XCT) === true
                if (installedByXct) {
                  yield* codingAgents.removeSkill(directory)
                }
                return content === null
                  ? []
                  : [
                      {
                        directory,
                        agents: readers,
                        change: installedByXct ? 'removed' : 'kept',
                      } as const,
                    ]
              }),
            { concurrency: 'unbounded' },
          )
          return changes.flat()
        }),
      })
    }),
  )
}
