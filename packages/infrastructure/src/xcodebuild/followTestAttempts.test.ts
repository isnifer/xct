import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import LiveProgressLost from '@xct/domain/events/LiveProgressLost'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Stream from 'effect/Stream'
import followTestAttempts from './followTestAttempts'

const fixture = `${import.meta.dirname}/../../fixtures/result-stream.json`

const followRecorded = (edit: (lines: Array<string>) => Array<string>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const lines = (yield* fileSystem.readFileString(fixture))
      .split('\n')
      .filter(line => line !== '')
    const stream = `${yield* fileSystem.makeTempDirectoryScoped()}/stream.json`
    yield* fileSystem.writeFileString(stream, `${edit(lines).join('\n')}\n`)
    const exited = yield* Deferred.make<void>()
    yield* Deferred.succeed(exited, undefined)

    return yield* Stream.runCollect(followTestAttempts(stream, exited))
  })

layer(BunFileSystem.layer)('followTestAttempts', it => {
  it.effect('gives the attempts of the stream and nothing else', () =>
    Effect.gen(function* () {
      const output = yield* followRecorded(lines => lines)

      expect([output.length, output.every(event => event instanceof TestAttempt)]).toStrictEqual([
        10,
        true,
      ])
    }),
  )

  it.effect(
    'tells the live progress is lost at the first event it cannot read, and reads no further',
    () =>
      Effect.gen(function* () {
        const output = yield* followRecorded(lines => [
          lines[0] ?? '',
          (lines[1] ?? '').replace('"_value":"Failure"', '"_value":"Flaked"'),
          lines[2] ?? '',
        ])

        expect(output.map(event => event._tag)).toStrictEqual(['TestAttempt', 'LiveProgressLost'])
        expect(output[1] instanceof LiveProgressLost && output[1].reason).toContain(
          'Expected "Success" | "Failure" | "Skipped" | "Expected Failure"\n  at ["structuredPayload"]["test"]["testStatus"]["_value"]',
        )
      }),
  )
})
