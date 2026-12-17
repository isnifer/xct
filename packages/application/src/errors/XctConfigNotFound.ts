import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** No `xct.config.ts` in the directory xct started in or in a directory above it. */
export default class XctConfigNotFound extends Schema.TaggedError<
  XctConfigNotFound,
  Brand.Brand<'XctConfigNotFound'>
>()('XctConfigNotFound', {
  start: Schema.String,
}) {}
