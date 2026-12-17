import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import DevicePlatform from '#application/config/DevicePlatform'

/** No simulator runtime of the platform, of the OS a device asks for, is installed: `installed` are the versions that are. */
export default class SimulatorRuntimeMissing extends Schema.TaggedError<
  SimulatorRuntimeMissing,
  Brand.Brand<'SimulatorRuntimeMissing'>
>()('SimulatorRuntimeMissing', {
  platform: DevicePlatform,
  os: Schema.NullOr(Schema.String),
  installed: Schema.Array(Schema.String),
}) {}
