import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** `xct sim` names a device the configuration does not declare under `simulators`. */
export default class NotASimulatorDevice extends Schema.TaggedError<
  NotASimulatorDevice,
  Brand.Brand<'NotASimulatorDevice'>
>()('NotASimulatorDevice', {
  device: Schema.String,
  simulators: Schema.Array(Schema.String),
}) {}
