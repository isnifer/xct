import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A run names no scheme, and xcodebuild finds none where it tests. */
export default class NoScheme extends Schema.TaggedError<NoScheme, Brand.Brand<'NoScheme'>>()(
  'NoScheme',
  {
    run: Schema.String,
    directory: Schema.String,
  },
) {}
