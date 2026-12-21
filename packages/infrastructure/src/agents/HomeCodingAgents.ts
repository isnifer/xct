import SkillFileInaccessible from '@xct/application/errors/SkillFileInaccessible'
import CodingAgents from '@xct/application/ports/CodingAgents'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import explainPlatformError from '#infrastructure/explainPlatformError'

/**
 * The coding agents in this account, each found by its configuration directory or its command on the `PATH`: Claude
 * Code reads skills from its configuration directory, `CLAUDE_CONFIG_DIR` or `~/.claude`; Codex (`CODEX_HOME` or
 * `~/.codex`), OpenCode (`$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`) and Pi (`PI_CODING_AGENT_DIR` or
 * `~/.pi/agent`) read them from the shared `~/.agents/skills`.
 */
const HomeCodingAgents = Layer.effect(
  CodingAgents,
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const skillFile = (directory: string) => path.join(directory, 'SKILL.md')
    const inaccessible =
      (file: string, operation: SkillFileInaccessible['operation']) => (error: Error) =>
        new SkillFileInaccessible({ file, operation, reason: explainPlatformError(error) })

    const home = yield* Config.String('HOME')
    const searchPath = yield* Config.String('PATH').pipe(Config.withDefault(''))
    const configured = (variable: string, otherwise: string) =>
      Config.String(variable).pipe(Config.withDefault(otherwise))
    const shared = path.join(home, '.agents', 'skills')
    const agents = [
      {
        agent: 'claude' as const,
        command: 'claude',
        directory: yield* configured('CLAUDE_CONFIG_DIR', path.join(home, '.claude')),
      },
      {
        agent: 'codex' as const,
        command: 'codex',
        directory: yield* configured('CODEX_HOME', path.join(home, '.codex')),
      },
      {
        agent: 'opencode' as const,
        command: 'opencode',
        directory: path.join(
          yield* configured('XDG_CONFIG_HOME', path.join(home, '.config')),
          'opencode',
        ),
      },
      {
        agent: 'pi' as const,
        command: 'pi',
        directory: yield* configured('PI_CODING_AGENT_DIR', path.join(home, '.pi', 'agent')),
      },
    ]

    const commandOnPath = (command: string) =>
      Effect.forEach(
        searchPath.split(':').filter(entry => entry.length > 0),
        entry => fileSystem.exists(path.join(entry, command)),
        { concurrency: 'unbounded' },
      ).pipe(Effect.map(results => results.some(Boolean)))

    return CodingAgents.of({
      locate: Effect.forEach(
        agents,
        ({ agent, command, directory }) =>
          Effect.all(
            {
              exists: fileSystem.exists(directory),
              onPath: commandOnPath(command),
            },
            { concurrency: 'unbounded' },
          ).pipe(
            Effect.map(({ exists, onPath }) => ({
              agent,
              found: exists || onPath,
              skills: agent === 'claude' ? path.join(directory, 'skills') : shared,
            })),
          ),
        { concurrency: 'unbounded' },
      ).pipe(
        Effect.map(found => ({ agents: found, shared })),
        Effect.orDie,
      ),
      readSkill: directory =>
        fileSystem.exists(skillFile(directory)).pipe(
          Effect.flatMap(exists =>
            exists ? fileSystem.readFileString(skillFile(directory)) : Effect.succeed(null),
          ),
          Effect.mapError(inaccessible(skillFile(directory), 'read')),
        ),
      writeSkill: (directory, content) =>
        fileSystem
          .makeDirectory(directory, { recursive: true })
          .pipe(
            Effect.andThen(fileSystem.writeFileString(skillFile(directory), content)),
            Effect.mapError(inaccessible(skillFile(directory), 'write')),
          ),
      removeSkill: directory =>
        fileSystem.remove(skillFile(directory)).pipe(
          Effect.andThen(fileSystem.readDirectory(directory)),
          Effect.flatMap(entries =>
            entries.length === 0 ? fileSystem.remove(directory) : Effect.void,
          ),
          Effect.mapError(inaccessible(skillFile(directory), 'remove')),
        ),
    })
  }).pipe(Effect.orDie),
)

export default HomeCodingAgents
