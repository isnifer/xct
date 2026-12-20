import type * as Brand from 'effect/Brand'
import type * as Duration from 'effect/Duration'
import * as Equal from 'effect/Equal'
import * as Schema from 'effect/Schema'
import RunFinished from '#domain/events/RunFinished'
import TestAttempted from '#domain/events/TestAttempted'
import type Issue from '#domain/value-objects/Issue'
import type LineCoverage from '#domain/value-objects/LineCoverage'
import type RunEnding from '#domain/value-objects/RunEnding'
import type Snapshot from '#domain/value-objects/Snapshot'
import TestAttempt from '#domain/value-objects/TestAttempt'
import RunReport from './RunReport'
import type TestResult from './TestResult'

/** A run of a scheme on one device while it goes: the last attempt of each test that finished one so far. */
export default class Run extends Schema.Class<Run, Brand.Brand<'Run'>>('Run')({
  name: Schema.NonEmptyString,
  scheme: Schema.NonEmptyString,
  destination: Schema.NonEmptyString,
  /** A passing test that took longer is slow. */
  slowTestThreshold: Schema.Duration,
  passesWithNoTests: Schema.Boolean,
  /** How many times a failed test may run again before it fails. */
  retries: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  iteration: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  attempts: Schema.Array(TestAttempt),
}) {
  /** A test attempted again keeps its place and its last attempt, so it counts once. */
  recordAttempt(attempt: TestAttempt): {
    readonly run: Run
    readonly events: ReadonlyArray<TestAttempted>
  } {
    const again = this.attempts.some(earlier => Equal.equals(earlier.id, attempt.id))
    const attempts = again
      ? this.attempts.map(earlier => (Equal.equals(earlier.id, attempt.id) ? attempt : earlier))
      : [...this.attempts, attempt]

    return {
      run: Run.make({ ...this, attempts }),
      events: [TestAttempted.make({ run: this.name, attempt })],
    }
  }

  /** The finished run knows each test's result, issues included, which its attempts do not tell. */
  finish(end: {
    readonly ending: RunEnding
    readonly buildDuration: Duration.Duration
    readonly testDuration: Duration.Duration
    readonly tests: ReadonlyArray<TestResult>
    readonly errors: ReadonlyArray<Issue>
    readonly snapshots: ReadonlyArray<Snapshot>
    readonly coverage: LineCoverage | null
    readonly log: string | null
  }): { readonly report: RunReport; readonly events: ReadonlyArray<RunFinished> } {
    const report = RunReport.make({
      name: this.name,
      scheme: this.scheme,
      destination: this.destination,
      slowTestThreshold: this.slowTestThreshold,
      passesWithNoTests: this.passesWithNoTests,
      retries: this.retries,
      iteration: this.iteration,
      ...end,
    })

    return { report, events: [RunFinished.make({ report })] }
  }
}
