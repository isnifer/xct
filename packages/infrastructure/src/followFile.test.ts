import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as Stream from 'effect/Stream'
import * as TestClock from 'effect/testing/TestClock'
import followFile from './followFile'

const MAX_STEPS = 1000

const readAll = (chunks: ReadonlyArray<Uint8Array>) => {
  const decoder = new TextDecoder()
  return chunks.map(chunk => decoder.decode(chunk, { stream: true })).join('')
}

/** The reader waits at the end of the file once its sleep is on the test clock; the file I/O before it is real. */
const untilTheReaderWaits = Effect.gen(function* () {
  for (let step = 0; step < MAX_STEPS; step++) {
    const waiting = yield* TestClock.testClockWith(clock =>
      Effect.succeed(clock.stateUnsafe().sleeps.length > 0),
    )
    if (waiting) {
      return
    }
    yield* TestClock.withLive(Effect.sleep('1 millis'))
  }
  return yield* Effect.die(`the reader did not reach the end of the file in ${MAX_STEPS} steps`)
})

layer(BunFileSystem.layer)('followFile', it => {
  it.effect(
    'reads what the writer appends while it runs, and ends once it finished and all is read',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const path = `${yield* fileSystem.makeTempDirectoryScoped()}/stream.json`
        yield* fileSystem.writeFileString(path, '')
        const finished = yield* Deferred.make<void>()

        const reader = yield* Stream.runCollect(followFile(path, finished)).pipe(
          Effect.forkChild({ startImmediately: true }),
        )
        yield* untilTheReaderWaits
        yield* fileSystem.writeFileString(path, '{"first":1}\n', { flag: 'a' })
        yield* TestClock.adjust('100 millis')
        yield* untilTheReaderWaits
        yield* fileSystem.writeFileString(path, '{"second":2}\n', { flag: 'a' })
        yield* Deferred.succeed(finished, undefined)
        yield* TestClock.adjust('100 millis')

        expect(readAll(yield* Fiber.join(reader))).toBe('{"first":1}\n{"second":2}\n')
      }),
  )

  it.effect(
    'reads what the writer wrote before it finished, even when it finished before the first read',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const path = `${yield* fileSystem.makeTempDirectoryScoped()}/stream.json`
        yield* fileSystem.writeFileString(path, '{"only":1}\n')
        const finished = yield* Deferred.make<void>()
        yield* Deferred.succeed(finished, undefined)

        expect(readAll(yield* Stream.runCollect(followFile(path, finished)))).toBe('{"only":1}\n')
      }),
  )
})
