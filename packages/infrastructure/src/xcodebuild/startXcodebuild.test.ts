import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import type * as ChildProcess from 'effect/process/ChildProcess'
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner'
import startXcodebuild from './startXcodebuild'

layer(BunServices.layer)('starting xcodebuild', it => {
  it.effect('gives the exit status once the log holds all xcodebuild printed', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const directory = yield* fileSystem.makeTempDirectoryScoped()
      const log = `${directory}/xcodebuild.log`

      const xcodebuild = yield* startXcodebuild({
        arguments: ['-version'],
        directory,
        log,
        testEnvironment: {},
      })

      const exitStatus = yield* xcodebuild.exitStatus

      expect([
        exitStatus,
        (yield* fileSystem.readFileString(log)).startsWith('Xcode '),
      ]).toStrictEqual([{ _tag: 'Exited', code: 0 }, true])
    }),
  )

  it.effect('gives the exit status of a failed xcodebuild, with its error in the log', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const directory = yield* fileSystem.makeTempDirectoryScoped()
      const log = `${directory}/xcodebuild.log`

      const xcodebuild = yield* startXcodebuild({
        arguments: ['-list', '-resultBundlePath', `${directory}/result.xcresult`],
        directory,
        log,
        testEnvironment: {},
      })

      const exitStatus = yield* xcodebuild.exitStatus

      expect(exitStatus).toStrictEqual({ _tag: 'Exited', code: 66 })
      expect(yield* fileSystem.readFileString(log)).toContain(
        'does not contain an Xcode project, workspace or package.',
      )
    }),
  )
})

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
