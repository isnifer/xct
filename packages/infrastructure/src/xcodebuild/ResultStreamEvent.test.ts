import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@effect/vitest'
import * as Schema from 'effect/Schema'
import ResultStreamEvent from './ResultStreamEvent'

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(ResultStreamEvent))
const recorded = readFileSync(`${import.meta.dirname}/../../fixtures/result-stream.json`, 'utf8')
  .split('\n')
  .filter(line => line !== '')

describe('the result stream xcodebuild writes', () => {
  it('reads every event of a recorded run: ten tests, one issue and five suites', () => {
    expect(recorded.map(line => decode(line).name._value)).toStrictEqual([
      ...Array.from({ length: 10 }, () => 'testFinished'),
      'issueEmitted',
      ...Array.from({ length: 5 }, () => 'testSuiteFinished'),
    ])
  })

  it('reads what a finished test tells: its path, its URL, how long it took and how it ended', () => {
    expect(decode(recorded[1])).toMatchObject({
      structuredPayload: {
        test: {
          identifier: { _value: 'ArithmeticTests/testFailsOnPurpose()' },
          identifierURL: {
            _value: 'test://com.apple.xcode/Sample/SampleTests/ArithmeticTests/testFailsOnPurpose',
          },
          duration: { _value: 0.42365503311157227 },
          testStatus: { _value: 'Failure' },
        },
      },
    })
  })

  it('refuses a finished test whose status it does not know, instead of reading it as some other event', () => {
    const unknownStatus = recorded[0].replace('"_value":"Success"', '"_value":"Flaked"')

    expect(() => decode(unknownStatus)).toThrow(
      'Expected "Success" | "Failure" | "Skipped" | "Expected Failure"\n  at ["structuredPayload"]["test"]["testStatus"]["_value"]',
    )
    expect(() => decode(unknownStatus)).toThrow('testFinished is read by its own schema')
  })
})
