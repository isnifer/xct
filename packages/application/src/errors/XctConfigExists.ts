import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** `xct init` writes no configuration over the one the directory has. */
export default class XctConfigExists extends Schema.TaggedError<
  XctConfigExists,
  Brand.Brand<'XctConfigExists'>
>()('XctConfigExists', {
  file: Schema.String,
}) {}
