import type * as Brand from 'effect/Brand'
import * as Duration from 'effect/Duration'
import * as Schema from 'effect/Schema'
import Issue from '#domain/value-objects/Issue'
import LineCoverage from '#domain/value-objects/LineCoverage'
import RunEnding from '#domain/value-objects/RunEnding'
import type RunOutcome from '#domain/value-objects/RunOutcome'
import Snapshot from '#domain/value-objects/Snapshot'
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
    /** A passing test that took longer is slow. */
    slowTestThreshold: Schema.Duration,
    ending: RunEnding,
    buildDuration: Schema.Duration,
    testDuration: Schema.Duration,
    tests: Schema.Array(TestResult),
    errors: Schema.Array(Issue),
    /** What happened to each snapshot the tests compared. */
    snapshots: Schema.Array(Snapshot),
    /** Null when the run measured none. */
    coverage: Schema.NullOr(LineCoverage),
    passesWithNoTests: Schema.Boolean,
    /** How many times a failed test may run again before it fails. */
    retries: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    /** The log of xcodebuild, which says what the results do not; none for a run `--bail` cancelled before it started. */
    log: Schema.NullOr(Schema.NonEmptyString),
    iteration: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  }).check(
    Schema.makeFilter(report => {
      if (report.ending === 'buildFailed' && report.errors.length === 0) {
        return 'a failed build says why'
      }
      if (report.ending === 'buildFailed' && report.tests.length > 0) {
        return 'a run whose build failed ran no tests'
      }
      if (
        report.log === null
        && (report.ending !== 'cancelled' || report.tests.length > 0 || report.errors.length > 0)
      ) {
        return 'only a run cancelled before it started has no log'
      }
      return undefined
    }),
  ),
) {
  get outcome(): RunOutcome {
    const failed =
      this.errors.length > 0
      || this.tests.some(test => test.status === 'failed')
      || this.coverage?.isBelowThreshold === true
    if (this.ending === 'cancelled') {
      return failed ? 'failed' : 'cancelled'
    }
    if (this.ending !== 'tested') {
      return this.ending
    }
    if (failed) {
      return 'failed'
    }
    if (this.tests.length === 0 && !this.passesWithNoTests) {
      return 'noTests'
    }
    return 'passed'
  }

  isSlow(test: TestResult): boolean {
    return test.status === 'passed' && Duration.isGreaterThan(test.duration, this.slowTestThreshold)
  }

  count(status: TestStatus): number {
    return this.tests.filter(test => test.status === status).length
  }
}
