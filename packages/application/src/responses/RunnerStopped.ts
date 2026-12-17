import Issue from '@xct/domain/value-objects/Issue'
import RunEnding from '@xct/domain/value-objects/RunEnding'
import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** The test runner stopped: how, how long building and testing took, and what failed outside the tests. */
export default class RunnerStopped extends Schema.TaggedClass<
  RunnerStopped,
  Brand.Brand<'RunnerStopped'>
>()('RunnerStopped', {
  ending: RunEnding,
  buildDuration: Schema.Duration,
  testDuration: Schema.Duration,
  errors: Schema.Array(Issue),
}) {}
