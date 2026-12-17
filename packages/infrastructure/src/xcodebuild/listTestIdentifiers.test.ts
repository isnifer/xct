import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import enumeration from '../../fixtures/enumerate-tests.json' with { type: 'json' }
import listTestIdentifiers from './listTestIdentifiers'
import TestEnumeration from './TestEnumeration'

describe(listTestIdentifiers, () => {
  it.effect(
    'gives the identifiers -only-testing takes, nested suites included, in the order xcodebuild lists them',
    () =>
      Effect.gen(function* () {
        expect(
          listTestIdentifiers(yield* Schema.decodeEffect(TestEnumeration)(enumeration)),
        ).toStrictEqual([
          'SampleTests/Addition/Nested/addsNegative()',
          'SampleTests/Addition/addsArguments(value:)',
          'SampleTests/Addition/addsZero()',
          'SampleTests/Addition/disabled()',
          'SampleTests/Addition/failsOnPurpose()',
          'SampleTests/ArithmeticTests/testAdds()',
          'SampleTests/ArithmeticTests/testFailsOnPurpose()',
          'SampleTests/ArithmeticTests/testSkips()',
          'SampleTests/ArithmeticTests/testTakesTime()',
          'SampleTests/FlakyTests/testPassesOnRetry()',
        ])
      }),
  )

  it('lists a test of two plans once', () => {
    const plan = (name: string) => ({
      kind: 'plan',
      name,
      children: [{ kind: 'target', name: 'T', children: [{ kind: 'test', name: 'a()' }] }],
    })

    expect(listTestIdentifiers({ values: [plan('One'), plan('Two')] })).toStrictEqual(['T/a()'])
  })
})
