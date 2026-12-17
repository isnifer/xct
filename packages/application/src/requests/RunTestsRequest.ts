import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

/** Test a scheme on one device. */
export default class RunTestsRequest extends Schema.Class<
  RunTestsRequest,
  Brand.Brand<'RunTestsRequest'>
>('RunTestsRequest')({
  name: Schema.NonEmptyString,
  scheme: Schema.NonEmptyString,
  destination: Schema.NonEmptyString,
  passesWithNoTests: Schema.Boolean,
  iteration: Schema.NullOr(Count),
  /** Variables the tests read from their environment. */
  testEnvironment: Schema.Record(Schema.String, Schema.String),
  /** Run a test again until it passes, or until it fails; xcodebuild refuses both at once. */
  rerun: Schema.NullOr(
    Schema.Union([
      Schema.TaggedStruct('RetryOnFailure', { retries: Count }),
      Schema.TaggedStruct('RepeatUntilFailure', { runs: Count }),
    ]),
  ),
}) {}
