import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import decodeResultStream from './decodeResultStream'
import ResultStreamEvent from './ResultStreamEvent'
import ResultStreamLineUnreadable from './ResultStreamLineUnreadable'

const fixture = `${import.meta.dirname}/../../fixtures/result-stream.json`

layer(BunFileSystem.layer)('decodeResultStream', it => {
  it.effect('reads the same events whichever bytes each chunk of the stream ends at', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const bytes = yield* fileSystem.readFile(fixture)
      const text = yield* fileSystem.readFileString(fixture)
      const chunks = Array.from({ length: Math.ceil(bytes.length / 7) }, (_, index) =>
        bytes.subarray(index * 7, index * 7 + 7),
      )

      const events = yield* Stream.runCollect(decodeResultStream(Stream.fromIterable(chunks)))

      expect(events).toStrictEqual(
        text
          .split('\n')
          .filter(line => line !== '')
          .map(line => Schema.decodeSync(Schema.fromJsonString(ResultStreamEvent))(line)),
      )
    }),
  )

  it.effect('fails with the number of the first line that is no event', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const [first] = (yield* fileSystem.readFileString(fixture)).split('\n')

      const failure = yield* Effect.flip(
        Stream.runCollect(
          decodeResultStream(Stream.make(new TextEncoder().encode(`${first}\n{"name":\n`))),
        ),
      )

      expect(failure).toStrictEqual(new ResultStreamLineUnreadable({ line: 2 }))
    }),
  )
})
