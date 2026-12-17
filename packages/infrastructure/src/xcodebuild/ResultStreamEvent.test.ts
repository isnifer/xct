import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Schema from 'effect/Schema'
import ResultStreamEvent from './ResultStreamEvent'

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(ResultStreamEvent))
const recorded = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem
  const stream = yield* fileSystem.readFileString(
    `${import.meta.dirname}/../../fixtures/result-stream.json`,
  )

  return stream.split('\n').filter(line => line !== '')
})

layer(BunFileSystem.layer)('the result stream xcodebuild writes', it => {
  it.effect('reads every event of a recorded run: ten tests, one issue and five suites', () =>
    Effect.gen(function* () {
      const lines = yield* recorded

      expect(lines.map(line => decode(line).name._value)).toStrictEqual([
        ...Array.from({ length: 10 }, () => 'testFinished'),
        'issueEmitted',
        ...Array.from({ length: 5 }, () => 'testSuiteFinished'),
      ])
    }),
  )

  it.effect(
    'reads what a finished test tells: its path, its URL, how long it took and how it ended',
    () =>
      Effect.gen(function* () {
        const lines = yield* recorded

        expect(decode(lines[1])).toMatchObject({
          structuredPayload: {
            test: {
              identifier: { _value: 'ArithmeticTests/testFailsOnPurpose()' },
              identifierURL: {
                _value:
                  'test://com.apple.xcode/Sample/SampleTests/ArithmeticTests/testFailsOnPurpose',
              },
              duration: { _value: 0.42365503311157227 },
              testStatus: { _value: 'Failure' },
            },
          },
        })
      }),
  )

  it.effect(
    'refuses a finished test whose status it does not know, instead of reading it as some other event',
    () =>
      Effect.gen(function* () {
        const lines = yield* recorded
        const unknownStatus = lines[0].replace('"_value":"Success"', '"_value":"Flaked"')

        expect(() => decode(unknownStatus)).toThrow(
          'Expected "Success" | "Failure" | "Skipped" | "Expected Failure"\n  at ["structuredPayload"]["test"]["testStatus"]["_value"]',
        )
        expect(() => decode(unknownStatus)).toThrow('testFinished is read by its own schema')
      }),
  )
})
