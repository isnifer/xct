import * as Effect from 'effect/Effect'
import type * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Stream from 'effect/Stream'

/** What a command printed to its standard output and error, and how it exited. */
export default function captureCommand(command: ChildProcess.Command) {
  return Effect.scoped(
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner
      const handle = yield* spawner.spawn(command)
      const [stdout, stderr, exitCode] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(handle.stdout)),
          Stream.mkString(Stream.decodeText(handle.stderr)),
          handle.exitCode,
        ],
        { concurrency: 'unbounded' },
      )
      return { stdout, stderr, exitCode }
    }),
  )
}
