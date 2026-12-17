import { describe, expect, it } from '@effect/vitest'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as SchemaIssue from 'effect/SchemaIssue'
import Issue from '#domain/value-objects/Issue'
import TestId from '#domain/value-objects/TestId'
import TestResult from './TestResult'

const id = TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testAdds()')
const issue = Issue.make({
  message: 'XCTAssertEqual failed: ("3") is not equal to ("4")',
  location: null,
})
const test = {
  id,
  duration: Duration.millis(12),
  attachments: [],
}

describe(TestResult, () => {
  it.each([
    {
      fields: { status: 'passed', issues: [], failedAttempts: 0 },
      isFlaky: false,
      case: 'passed at once',
    },
    {
      fields: { status: 'passed', issues: [issue], failedAttempts: 2 },
      isFlaky: true,
      case: 'passed on its third attempt',
    },
    {
      fields: { status: 'failed', issues: [issue], failedAttempts: 0 },
      isFlaky: false,
      case: 'failed',
    },
    {
      fields: { status: 'expectedFailure', issues: [], failedAttempts: 0 },
      isFlaky: false,
      case: 'failed as expected',
    },
    {
      fields: { status: 'skipped', issues: [], failedAttempts: 0 },
      isFlaky: false,
      case: 'skipped',
    },
  ] as const)('is flaky only when it passed after failing: $case', ({ fields, isFlaky }) => {
    expect(TestResult.make({ ...test, ...fields }).isFlaky).toBe(isFlaky)
  })

  it.effect.each([
    {
      fields: { status: 'failed', issues: [], failedAttempts: 0 },
      rule: 'a failed test says what failed',
    },
    {
      fields: { status: 'failed', issues: [issue], failedAttempts: 1 },
      rule: 'only a test that passed in the end has failed attempts before it',
    },
    {
      fields: { status: 'skipped', issues: [], failedAttempts: 1 },
      rule: 'only a test that passed in the end has failed attempts before it',
    },
    {
      fields: { status: 'passed', issues: [issue], failedAttempts: 0 },
      rule: 'a test that passed at once, failed as expected or was skipped has no issues',
    },
    {
      fields: { status: 'skipped', issues: [issue], failedAttempts: 0 },
      rule: 'a test that passed at once, failed as expected or was skipped has no issues',
    },
    {
      fields: { status: 'expectedFailure', issues: [issue], failedAttempts: 0 },
      rule: 'a test that passed at once, failed as expected or was skipped has no issues',
    },
    {
      fields: { status: 'expectedFailure', issues: [], failedAttempts: 1 },
      rule: 'only a test that passed in the end has failed attempts before it',
    },
    {
      fields: { status: 'passed', issues: [], failedAttempts: -1 },
      rule: 'Expected a value greater than or equal to 0',
    },
  ] as const)(
    'refuses $fields.status with $fields.issues.length issues and $fields.failedAttempts failed attempts: $rule',
    ({ fields, rule }) =>
      Effect.gen(function* () {
        const refusal = yield* Effect.flip(TestResult.makeEffect({ ...test, ...fields }))

        expect(SchemaIssue.makeFormatterDefault()(refusal)).toContain(rule)
      }),
  )
})
