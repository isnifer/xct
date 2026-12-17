import type * as Brand from 'effect/Brand'
import type * as Duration from 'effect/Duration'
import * as Equal from 'effect/Equal'
import * as Schema from 'effect/Schema'
import RunFinished from '#domain/events/RunFinished'
import TestFinished from '#domain/events/TestFinished'
import type Issue from '#domain/value-objects/Issue'
import type RunEnding from '#domain/value-objects/RunEnding'
import RunReport from './RunReport'
import TestResult from './TestResult'

/** A run of a scheme on one device while it goes: the tests that finished so far. */
export default class Run extends Schema.Class<Run, Brand.Brand<'Run'>>('Run')({
  name: Schema.NonEmptyString,
  scheme: Schema.NonEmptyString,
  destination: Schema.NonEmptyString,
  passesWithNoTests: Schema.Boolean,
  iteration: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  tests: Schema.Array(TestResult),
}) {
  /** A retried test keeps its place and its last attempt. */
  recordTest(result: TestResult): {
    readonly run: Run
    readonly events: ReadonlyArray<TestFinished>
  } {
    const retried = this.tests.some(test => Equal.equals(test.id, result.id))
    const tests = retried
      ? this.tests.map(test => (Equal.equals(test.id, result.id) ? result : test))
      : [...this.tests, result]

    return {
      run: Run.make({ ...this, tests }),
      events: [TestFinished.make({ result })],
    }
  }

  finish(end: {
    readonly ending: RunEnding
    readonly buildDuration: Duration.Duration
    readonly testDuration: Duration.Duration
    readonly errors: ReadonlyArray<Issue>
  }): { readonly report: RunReport; readonly events: ReadonlyArray<RunFinished> } {
    const report = RunReport.make({
      name: this.name,
      scheme: this.scheme,
      destination: this.destination,
      passesWithNoTests: this.passesWithNoTests,
      iteration: this.iteration,
      tests: this.tests,
      ...end,
    })

    return { report, events: [RunFinished.make({ report })] }
  }
}
