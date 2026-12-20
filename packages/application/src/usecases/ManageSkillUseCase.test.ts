import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import CodingAgents from '#application/ports/CodingAgents'
import type CodingAgent from '#application/skill/CodingAgent'
import ManageSkillUseCase from './ManageSkillUseCase'

const SKILL = '---\nname: xct\n---\n\n# xct\n'
const OLDER_SKILL = '---\nname: xct\n---\n\n# xct 0.1\n'
const CLAUDE = '/home/.claude/skills/xct'
const SHARED = '/home/.agents/skills/xct'

const manageSkill = ({
  found,
  files = {},
}: {
  found: ReadonlyArray<CodingAgent>
  files?: Record<string, string>
}) => {
  const skills = new Map(Object.entries(files))
  const layer = ManageSkillUseCase.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(CodingAgents, {
          locate: Effect.succeed({
            agents: (['claude', 'codex', 'opencode', 'pi'] as const).map(agent => ({
              agent,
              found: found.includes(agent),
              skills: agent === 'claude' ? '/home/.claude/skills' : '/home/.agents/skills',
            })),
            shared: '/home/.agents/skills',
          }),
          readSkill: directory => Effect.succeed(skills.get(directory) ?? null),
          writeSkill: (directory, content) =>
            Effect.sync(() => {
              skills.set(directory, content)
            }),
          removeSkill: directory =>
            Effect.sync(() => {
              skills.delete(directory)
            }),
        }),
        Path.layer,
      ),
    ),
  )
  return {
    skills,
    run: <A, E>(use: (useCase: ManageSkillUseCase['Service']) => Effect.Effect<A, E>) =>
      ManageSkillUseCase.use(use).pipe(Effect.provide(layer)),
  }
}

describe(ManageSkillUseCase, () => {
  it.effect('installs into every agent found, once per directory, and again changes nothing', () =>
    Effect.gen(function* () {
      const { skills, run } = manageSkill({ found: ['claude', 'codex', 'pi'] })
      const setUp = run(useCase => useCase.setUp({ skill: SKILL, agents: [], force: false }))

      expect([yield* setUp, yield* setUp]).toStrictEqual([
        [
          { directory: CLAUDE, agents: ['claude'], change: 'created' },
          { directory: SHARED, agents: ['codex', 'pi'], change: 'created' },
        ],
        [
          { directory: CLAUDE, agents: ['claude'], change: 'unchanged' },
          { directory: SHARED, agents: ['codex', 'pi'], change: 'unchanged' },
        ],
      ])
      expect(skills.get(CLAUDE)).toBe(
        `${SKILL}\n<!-- Installed by "xct skill setup". Remove it with "xct skill remove". -->\n`,
      )
    }),
  )

  it.effect('installs into the shared directory when no agent is found', () =>
    Effect.gen(function* () {
      const { run } = manageSkill({ found: [] })

      expect(
        yield* run(useCase => useCase.setUp({ skill: SKILL, agents: [], force: false })),
      ).toStrictEqual([{ directory: SHARED, agents: [], change: 'created' }])
    }),
  )

  it.effect('installs into the agents named, found or not', () =>
    Effect.gen(function* () {
      const { run } = manageSkill({ found: ['codex'] })

      expect(
        yield* run(useCase => useCase.setUp({ skill: SKILL, agents: ['claude'], force: false })),
      ).toStrictEqual([{ directory: CLAUDE, agents: ['claude'], change: 'created' }])
    }),
  )

  it.effect(
    'updates what an older xct installed, keeps a skill it did not install unless forced',
    () =>
      Effect.gen(function* () {
        const { skills, run } = manageSkill({
          found: ['claude', 'codex'],
          files: { [SHARED]: 'my own xct skill\n' },
        })
        yield* run(useCase => useCase.setUp({ skill: OLDER_SKILL, agents: [], force: false }))

        const kept = yield* run(useCase =>
          useCase.setUp({ skill: SKILL, agents: [], force: false }),
        )
        const forced = yield* run(useCase =>
          useCase.setUp({ skill: SKILL, agents: ['codex'], force: true }),
        )

        expect([kept, forced, yield* run(useCase => useCase.status(SKILL))]).toStrictEqual([
          [
            { directory: CLAUDE, agents: ['claude'], change: 'updated' },
            { directory: SHARED, agents: ['codex'], change: 'kept' },
          ],
          [{ directory: SHARED, agents: ['codex'], change: 'updated' }],
          [
            { agent: 'claude', found: true, directory: CLAUDE, state: 'current' },
            { agent: 'codex', found: true, directory: SHARED, state: 'current' },
            { agent: 'opencode', found: false, directory: SHARED, state: 'current' },
            { agent: 'pi', found: false, directory: SHARED, state: 'current' },
          ],
        ])
        expect(skills.size).toBe(2)
      }),
  )

  it.effect('tells each agent a missing, current, outdated or foreign skill', () =>
    Effect.gen(function* () {
      const { run } = manageSkill({ found: ['claude'], files: { [SHARED]: 'my own xct skill\n' } })
      const missing = yield* run(useCase => useCase.status(SKILL))
      yield* run(useCase => useCase.setUp({ skill: OLDER_SKILL, agents: ['claude'], force: false }))

      expect([
        missing.map(({ state }) => state),
        (yield* run(useCase => useCase.status(SKILL))).map(({ state }) => state),
      ]).toStrictEqual([
        ['missing', 'foreign', 'foreign', 'foreign'],
        ['outdated', 'foreign', 'foreign', 'foreign'],
      ])
    }),
  )

  it.effect('removes only what xct installed, from every agent, and again removes nothing', () =>
    Effect.gen(function* () {
      const { skills, run } = manageSkill({
        found: [],
        files: { [SHARED]: 'my own xct skill\n' },
      })
      yield* run(useCase => useCase.setUp({ skill: SKILL, agents: ['claude'], force: false }))
      const remove = run(useCase => useCase.remove([]))

      expect([yield* remove, yield* remove]).toStrictEqual([
        [
          { directory: CLAUDE, agents: ['claude'], change: 'removed' },
          { directory: SHARED, agents: ['codex', 'opencode', 'pi'], change: 'kept' },
        ],
        [{ directory: SHARED, agents: ['codex', 'opencode', 'pi'], change: 'kept' }],
      ])
      expect([...skills.keys()]).toStrictEqual([SHARED])
    }),
  )

  it.effect('removes from the agents named only', () =>
    Effect.gen(function* () {
      const { run } = manageSkill({ found: ['claude', 'codex'] })
      yield* run(useCase => useCase.setUp({ skill: SKILL, agents: [], force: false }))

      expect(yield* run(useCase => useCase.remove(['codex']))).toStrictEqual([
        { directory: SHARED, agents: ['codex'], change: 'removed' },
      ])
    }),
  )
})
