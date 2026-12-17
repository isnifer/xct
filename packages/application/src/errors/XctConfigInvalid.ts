import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** What is wrong with a configuration: every problem at once, each with where it is, e.g. `runs[1].devices[0]`. */
export default class XctConfigInvalid extends Schema.TaggedError<
  XctConfigInvalid,
  Brand.Brand<'XctConfigInvalid'>
>()('XctConfigInvalid', {
  file: Schema.String,
  problems: Schema.Array(Schema.String),
}) {}
