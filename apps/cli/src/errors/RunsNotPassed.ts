import RunOutcome from '@xct/domain/value-objects/RunOutcome'
import type * as Brand from 'effect/Brand'
import * as Runtime from 'effect/Runtime'
import * as Schema from 'effect/Schema'

/** The worst outcome of the runs, when it is no pass; their reports already say why. */
export default class RunsNotPassed extends Schema.TaggedError<
  RunsNotPassed,
  Brand.Brand<'RunsNotPassed'>
>()('RunsNotPassed', { outcome: RunOutcome }) {
  override get [Runtime.errorExitCode]() {
    return { passed: 0, failed: 1, noTests: 1, cancelled: 1, buildFailed: 2, interrupted: 130 }[
      this.outcome
    ]
  }

  override readonly [Runtime.errorReported] = false
}
