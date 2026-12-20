import ArtifactNotWritten from '@xct/application/errors/ArtifactNotWritten'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Record from 'effect/Record'
import * as Stream from 'effect/Stream'
import explainPlatformError from '#infrastructure/explainPlatformError'

type XcodebuildInvocation = {
  readonly arguments: ReadonlyArray<string>
  readonly directory: string
  readonly log: string
  /** Handed to the tests: xcodebuild passes `TEST_RUNNER_<name>` on to them as `<name>`. */
  readonly testEnvironment: Record.ReadonlyRecord<string, string>
}

/** Closing the scope while xcodebuild runs means quitting at once: SIGINT, then SIGKILL after this long. */
const SCOPE_CLOSE_KILL_AFTER = Duration.seconds(1)

/**
 * Starts xcodebuild in its own process group, with its whole output in the log. Its `exitStatus` waits for xcodebuild to
 * exit and the log to hold all of its output, or fails once the log cannot be written; `interrupt` sends the group the
 * SIGINT of Ctrl-C and returns at once, so xcodebuild stops the tests and still writes its result bundle while
 * `exitStatus` waits, and a second Ctrl-C can cut that wait short.
 */
const startXcodebuild = Effect.fn('startXcodebuild')(function* (invocation: XcodebuildInvocation) {
  const spawner = yield* ChildProcessSpawner
  const fileSystem = yield* FileSystem.FileSystem
  const xcodebuild = yield* spawner.spawn(
    ChildProcess.make('xcrun', ['xcodebuild', ...invocation.arguments], {
      cwd: invocation.directory,
      env: Record.mapKeys(invocation.testEnvironment, name => `TEST_RUNNER_${name}`),
      extendEnv: true,
      stdin: 'ignore',
      killSignal: 'SIGINT',
      forceKillAfter: SCOPE_CLOSE_KILL_AFTER,
    }),
  )
  const logged = yield* xcodebuild.all.pipe(
    Stream.run(fileSystem.sink(invocation.log)),
    Effect.mapError(
      error =>
        new ArtifactNotWritten({ file: invocation.log, reason: explainPlatformError(error) }),
    ),
    Effect.forkScoped,
  )

  return {
    exitStatus: Fiber.join(logged).pipe(Effect.andThen(xcodebuild.exitStatus)),
    interrupt: Effect.sync(() => process.kill(-Number(xcodebuild.pid), 'SIGINT')),
  }
})

export default startXcodebuild
