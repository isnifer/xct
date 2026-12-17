import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Record from 'effect/Record'
import * as Stream from 'effect/Stream'

type XcodebuildInvocation = {
  readonly arguments: ReadonlyArray<string>
  readonly directory: string
  readonly log: string
  /** Handed to the tests: xcodebuild passes `TEST_RUNNER_<name>` on to them as `<name>`. */
  readonly testEnvironment: Record.ReadonlyRecord<string, string>
}

/**
 * Starts xcodebuild with its whole output in the log. Its `exitStatus` waits for xcodebuild to exit and the log to hold all
 * of its output; `interrupt` stops it the way Ctrl-C does, the tests it runs included. Closing the scope interrupts xcodebuild the way Ctrl-C does, so it still writes its result bundle.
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
    }),
  )
  const logged = yield* xcodebuild.all.pipe(
    Stream.run(fileSystem.sink(invocation.log)),
    Effect.forkScoped,
  )

  return {
    exitStatus: Fiber.join(logged).pipe(Effect.andThen(xcodebuild.exitStatus)),
    interrupt: xcodebuild.kill({ killSignal: 'SIGINT' }),
  }
})

export default startXcodebuild
