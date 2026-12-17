import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A simulator of a device the runs test on: the device's own for worker 1, a copy for each further worker. */
export default class SimulatorReserved extends Schema.TaggedClass<
  SimulatorReserved,
  Brand.Brand<'SimulatorReserved'>
>()('SimulatorReserved', {
  device: Schema.NonEmptyString,
  simulator: Schema.NonEmptyString,
  worker: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
}) {}
