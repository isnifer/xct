import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** The devices the chosen runs test on, each once, in the order they were chosen, before any run starts. */
export default class RunsPlanned extends Schema.TaggedClass<
  RunsPlanned,
  Brand.Brand<'RunsPlanned'>
>()('RunsPlanned', {
  devices: Schema.Array(Schema.NonEmptyString).check(Schema.isMinLength(1)),
}) {}
