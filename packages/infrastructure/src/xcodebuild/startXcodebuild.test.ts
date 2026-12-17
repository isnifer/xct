import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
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
