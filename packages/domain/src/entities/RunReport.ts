import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import Issue from '#domain/value-objects/Issue'
import RunEnding from '#domain/value-objects/RunEnding'
import type RunOutcome from '#domain/value-objects/RunOutcome'
import type TestStatus from '#domain/value-objects/TestStatus'
import TestResult from './TestResult'

/** One run of a scheme on one device: what it built, what its tests did and what failed outside them. */
export default class RunReport extends Schema.Class<RunReport, Brand.Brand<'RunReport'>>(
  'RunReport',
)(
  Schema.Struct({
    name: Schema.NonEmptyString,
    scheme: Schema.NonEmptyString,
    destination: Schema.NonEmptyString,
    ending: RunEnding,
    buildDuration: Schema.Duration,
    testDuration: Schema.Duration,
    tests: Schema.Array(TestResult),
    errors: Schema.Array(Issue),
    passesWithNoTests: Schema.Boolean,
    iteration: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  }).check(
    Schema.makeFilter(report => {
      if (report.ending === 'buildFailed' && report.errors.length === 0) {
        return 'a failed build says why'
      }
      if (report.ending === 'buildFailed' && report.tests.length > 0) {
        return 'a run whose build failed ran no tests'
      }
      return undefined
    }),
  ),
) {
  get outcome(): RunOutcome {
    if (this.ending !== 'tested') {
      return this.ending
    }
    if (this.errors.length > 0 || this.tests.some(test => test.status === 'failed')) {
      return 'failed'
    }
    if (this.tests.length === 0 && !this.passesWithNoTests) {
      return 'noTests'
    }
    return 'passed'
  }

  count(status: TestStatus): number {
    return this.tests.filter(test => test.status === status).length
  }
}
