import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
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
  it.effect(
    'reads every event of a recorded run: ten test attempts, one issue and five suites',
    () =>
      Effect.gen(function* () {
        const lines = yield* recorded

        expect(
          lines.map(line => {
            const event = decode(line)
            return event instanceof TestAttempt ? event._tag : event.name._value
          }),
        ).toStrictEqual([
          ...Array.from({ length: 10 }, () => 'TestAttempt'),
          'issueEmitted',
          ...Array.from({ length: 5 }, () => 'testSuiteFinished'),
        ])
      }),
  )

  it.effect('reads a finished test as an attempt of the test its target, path and name make', () =>
    Effect.gen(function* () {
      const lines = yield* recorded

      expect(decode(lines[1])).toStrictEqual(
        TestAttempt.make({
          id: TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testFailsOnPurpose()'),
          status: 'failed',
          duration: Duration.seconds(0.42365503311157227),
        }),
      )
    }),
  )

  it.effect('reads a call of a parameterized test as an attempt of that test', () =>
    Effect.gen(function* () {
      const lines = yield* recorded

      expect(decode(lines[5])).toMatchObject({
        id: TestId.fromIdentifier('SampleTests', 'Addition/addsArguments(value:)'),
      })
    }),
  )

  it.effect.each([
    { status: 'Success', is: 'passed' },
    { status: 'Failure', is: 'failed' },
    { status: 'Expected Failure', is: 'expectedFailure' },
    { status: 'Skipped', is: 'skipped' },
  ] as const)('reads $status as $is', ({ status, is }) =>
    Effect.gen(function* () {
      const lines = yield* recorded
      const attempt = lines[0].replace('"_value":"Success"', `"_value":"${status}"`)

      expect(decode(attempt)).toMatchObject({ status: is })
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

  it.effect('refuses a finished test whose URL names no target', () =>
    Effect.gen(function* () {
      const lines = yield* recorded
      const noTarget = lines[0].replace(
        String.raw`test:\/\/com.apple.xcode\/Sample\/SampleTests\/ArithmeticTests\/testAdds`,
        String.raw`test:\/\/com.apple.xcode\/Sample`,
      )

      expect(() => decode(noTarget)).toThrow(
        'a test URL names its container and target\n  at ["structuredPayload"]["test"]["identifierURL"]["_value"]',
      )
    }),
  )
})
