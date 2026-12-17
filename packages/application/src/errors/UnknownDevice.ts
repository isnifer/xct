import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** `--device` names a device the configuration does not declare. */
export default class UnknownDevice extends Schema.TaggedError<
  UnknownDevice,
  Brand.Brand<'UnknownDevice'>
>()('UnknownDevice', {
  device: Schema.String,
  devices: Schema.Array(Schema.String),
}) {}
