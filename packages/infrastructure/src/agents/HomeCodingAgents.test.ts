import { BunServices } from '@effect/platform-bun'
import { describe, expect, it } from '@effect/vitest'
import CodingAgents from '@xct/application/ports/CodingAgents'
import * as ConfigProvider from 'effect/ConfigProvider'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import HomeCodingAgents from './HomeCodingAgents'

const agentsIn = (env: Record<string, string>) =>
  CodingAgents.pipe(
    Effect.provide(
      HomeCodingAgents.pipe(
        Layer.provide(
          Layer.mergeAll(BunServices.layer, ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
        ),
      ),
    ),
  )
const makeHome = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem
  return { fileSystem, home: yield* fileSystem.makeTempDirectoryScoped() }
})

describe('the coding agents of the home directory', () => {
  it.effect('finds an agent by its configuration directory, or by its command on the PATH', () =>
    Effect.gen(function* () {
      const { fileSystem, home } = yield* makeHome
      yield* fileSystem.makeDirectory(`${home}/.claude`)
      yield* fileSystem.makeDirectory(`${home}/bin`)
      yield* fileSystem.writeFileString(`${home}/bin/pi`, '#!/bin/sh\n', { mode: 0o755 })

      expect(yield* (yield* agentsIn({ HOME: home, PATH: `${home}/bin` })).locate).toStrictEqual({
        agents: [
          { agent: 'claude', found: true, skills: `${home}/.claude/skills` },
          { agent: 'codex', found: false, skills: `${home}/.agents/skills` },
          { agent: 'opencode', found: false, skills: `${home}/.agents/skills` },
          { agent: 'pi', found: true, skills: `${home}/.agents/skills` },
        ],
        shared: `${home}/.agents/skills`,
      })
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )

  it.effect("takes the directories the agents' variables name", () =>
    Effect.gen(function* () {
      const { fileSystem, home } = yield* makeHome
      yield* fileSystem.makeDirectory(`${home}/work/claude`, { recursive: true })
      yield* fileSystem.makeDirectory(`${home}/work/codex`)
      yield* fileSystem.makeDirectory(`${home}/work/xdg/opencode`, { recursive: true })
      yield* fileSystem.makeDirectory(`${home}/work/pi`)

      const { agents } = yield* (yield* agentsIn({
        HOME: home,
        CLAUDE_CONFIG_DIR: `${home}/work/claude`,
        CODEX_HOME: `${home}/work/codex`,
        XDG_CONFIG_HOME: `${home}/work/xdg`,
        PI_CODING_AGENT_DIR: `${home}/work/pi`,
      })).locate

      expect(agents.map(({ agent, found, skills }) => `${agent} ${found} ${skills}`)).toStrictEqual(
        [
          `claude true ${home}/work/claude/skills`,
          `codex true ${home}/.agents/skills`,
          `opencode true ${home}/.agents/skills`,
          `pi true ${home}/.agents/skills`,
        ],
      )
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )

  it.effect('writes a skill, and removes it with its directory', () =>
    Effect.gen(function* () {
      const { fileSystem, home } = yield* makeHome
      const directory = `${home}/.agents/skills/xct`
      const skills = yield* agentsIn({ HOME: home })

      const missing = yield* skills.readSkill(directory)
      yield* skills.writeSkill(directory, '# xct\n')
      const written = yield* skills.readSkill(directory)
      yield* skills.removeSkill(directory)

      expect([
        missing,
        written,
        yield* fileSystem.readDirectory(`${home}/.agents/skills`),
      ]).toStrictEqual([null, '# xct\n', []])
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
})
