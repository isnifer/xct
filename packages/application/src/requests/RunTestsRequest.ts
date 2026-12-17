import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** Test a scheme on one device. */
export default class RunTestsRequest extends Schema.Class<
  RunTestsRequest,
  Brand.Brand<'RunTestsRequest'>
>('RunTestsRequest')({
  name: Schema.NonEmptyString,
  scheme: Schema.NonEmptyString,
  destination: Schema.NonEmptyString,
  passesWithNoTests: Schema.Boolean,
  iteration: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  /** Variables the tests read from their environment. */
  testEnvironment: Schema.Record(Schema.String, Schema.String),
}) {}
