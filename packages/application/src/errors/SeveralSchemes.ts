import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A run names no scheme, and xcodebuild finds several where it tests, none of them the one scheme of a Swift package. */
export default class SeveralSchemes extends Schema.TaggedError<
  SeveralSchemes,
  Brand.Brand<'SeveralSchemes'>
>()('SeveralSchemes', {
  run: Schema.String,
  schemes: Schema.Array(Schema.String),
}) {}
