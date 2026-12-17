import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import Issue from '#domain/value-objects/Issue'
import TestId from '#domain/value-objects/TestId'
import TestStatus from '#domain/value-objects/TestStatus'

/** One test in one run on one device. */
export default class TestResult extends Schema.Class<TestResult, Brand.Brand<'TestResult'>>(
  'TestResult',
)(
  Schema.Struct({
    id: TestId,
    status: TestStatus,
    duration: Schema.Duration,
    issues: Schema.Array(Issue),
    failedAttempts: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    attachments: Schema.Array(Schema.NonEmptyString),
  }).check(
    Schema.makeFilter(test => {
      if (test.status === 'failed' && test.issues.length === 0) {
        return 'a failed test says what failed'
      }
      if (test.failedAttempts > 0 && test.status !== 'passed') {
        return 'only a test that passed in the end has failed attempts before it'
      }
      if (test.issues.length > 0 && test.status !== 'failed' && test.failedAttempts === 0) {
        return 'a test that passed at once, failed as expected or was skipped has no issues'
      }
      return undefined
    }),
  ),
) {
  /** It passed, but only after failing. */
  get isFlaky(): boolean {
    return this.status === 'passed' && this.failedAttempts > 0
  }
}
