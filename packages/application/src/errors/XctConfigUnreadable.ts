import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** An `xct.config.ts` that does not run, or exports no configuration, so there is nothing to check. */
export default class XctConfigUnreadable extends Schema.TaggedError<
  XctConfigUnreadable,
  Brand.Brand<'XctConfigUnreadable'>
>()('XctConfigUnreadable', {
  file: Schema.String,
  reason: Schema.String,
}) {}
