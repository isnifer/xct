import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import DevicePlatform from '#application/config/DevicePlatform'

/** No installed runtime of the platform and OS has the model a device asks for: `models` are the ones they have. */
export default class SimulatorModelMissing extends Schema.TaggedError<
  SimulatorModelMissing,
  Brand.Brand<'SimulatorModelMissing'>
>()('SimulatorModelMissing', {
  platform: DevicePlatform,
  os: Schema.NullOr(Schema.String),
  model: Schema.String,
  models: Schema.Array(Schema.String),
}) {}
