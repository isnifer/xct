import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import ArtifactNotWritten from '@xct/application/errors/ArtifactNotWritten'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import type * as ChildProcess from 'effect/process/ChildProcess'
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner'
import startXcodebuild from './startXcodebuild'

layer(BunFileSystem.layer)('the command that starts xcodebuild', it => {
  it.effect('hands the test environment on through xcodebuild and interrupts it like Ctrl-C', () =>
    Effect.gen(function* () {
      const spawned: Array<ChildProcess.Command> = []
      const spawner = ChildProcessSpawner.ChildProcessSpawner.of(
        ChildProcessSpawner.make(command =>
          Effect.sync(() => spawned.push(command)).pipe(Effect.andThen(Effect.die('not spawned'))),
        ),
      )

      yield* startXcodebuild({
        arguments: ['test', '-scheme', 'Sample'],
        directory: '/work/Sample',
        log: '/work/xcodebuild.log',
        testEnvironment: { SAMPLE_FAIL: '1' },
      }).pipe(
        Effect.scoped,
        Effect.exit,
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      )

      expect(spawned).toMatchObject([
        {
          command: 'xcrun',
          args: ['xcodebuild', 'test', '-scheme', 'Sample'],
          options: {
            cwd: '/work/Sample',
            env: { TEST_RUNNER_SAMPLE_FAIL: '1' },
            extendEnv: true,
            killSignal: 'SIGINT',
          },
        },
      ])
    }),
  )
})

layer(BunServices.layer, { excludeTestServices: true })(
  'xcodebuild whose log cannot be written',
  it => {
    it.effect(
      'fails with the log and why it cannot be written, and leaves no xcodebuild running',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const directory = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
          yield* fileSystem.writeFileString(
            `${directory}/xcrun`,
            '#!/bin/sh\nwhile true; do echo testing; sleep 0.05; done\n',
            { mode: 0o755 },
          )
          const path = process.env.PATH
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              process.env.PATH = `${directory}:${path}`
            }),
            () =>
              Effect.sync(() => {
                process.env.PATH = path
              }),
          )
          const log = `${directory}/missing/xcodebuild.log`

          const failure = yield* Effect.scoped(
            Effect.flatMap(
              startXcodebuild({ arguments: [], directory, log, testEnvironment: {} }),
              xcodebuild => Effect.flip(xcodebuild.exitStatus),
            ),
          )

          expect([
            failure,
            Bun.spawnSync(['pgrep', '-f', `${directory}/xcrun`]).exitCode,
          ]).toStrictEqual([
            new ArtifactNotWritten({
              file: log,
              reason: `ENOENT: no such file or directory, open '${log}'`,
            }),
            1,
          ])
        }),
    )
  },
)
