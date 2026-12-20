import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** devicectl cannot list the physical devices paired with this Mac. */
export default class PairedDevicesUnreadable extends Schema.TaggedError<
  PairedDevicesUnreadable,
  Brand.Brand<'PairedDevicesUnreadable'>
>()('PairedDevicesUnreadable', {
  reason: Schema.String,
}) {}
