import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import RunEnding from '@xct/domain/value-objects/RunEnding'
import Snapshot from '@xct/domain/value-objects/Snapshot'
import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/**
 * The test runner stopped: how, how long building and testing took, each test's result with its issues, and what failed
 * outside the tests.
 */
export default class RunnerStopped extends Schema.TaggedClass<
  RunnerStopped,
  Brand.Brand<'RunnerStopped'>
>()('RunnerStopped', {
  ending: RunEnding,
  buildDuration: Schema.Duration,
  testDuration: Schema.Duration,
  tests: Schema.Array(TestResult),
  errors: Schema.Array(Issue),
  /** What happened to each snapshot the tests compared. */
  snapshots: Schema.Array(Snapshot),
  /** The log of xcodebuild's last step, which says what the results do not. */
  log: Schema.NonEmptyString,
}) {}
