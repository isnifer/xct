import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A line of xcodebuild's result stream that is no event xct reads, numbered from 1. */
export default class ResultStreamLineUnreadable extends Schema.TaggedError<
  ResultStreamLineUnreadable,
  Brand.Brand<'ResultStreamLineUnreadable'>
>()('ResultStreamLineUnreadable', {
  line: Schema.Int,
}) {}
