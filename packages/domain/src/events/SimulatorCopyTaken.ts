import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/**
 * The simulator a device names is in use, by another xct or by something that booted it outside xct, so the runs test
 * on its copy, which has only the settings of the configuration, not ones changed by hand.
 */
export default class SimulatorCopyTaken extends Schema.TaggedClass<
  SimulatorCopyTaken,
  Brand.Brand<'SimulatorCopyTaken'>
>()('SimulatorCopyTaken', {
  device: Schema.NonEmptyString,
  simulator: Schema.NonEmptyString,
  copy: Schema.NonEmptyString,
}) {}
