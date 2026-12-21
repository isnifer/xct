import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** The test identifiers a run is about to execute, enumerated before `test-without-building` starts. */
export default class TestsDiscovered extends Schema.TaggedClass<
  TestsDiscovered,
  Brand.Brand<'TestsDiscovered'>
>()('TestsDiscovered', {
  run: Schema.NonEmptyString,
  identifiers: Schema.Array(Schema.NonEmptyString),
}) {}
