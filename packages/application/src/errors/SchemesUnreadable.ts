import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** xcodebuild cannot list the schemes where a run tests: no project, workspace or package there. */
export default class SchemesUnreadable extends Schema.TaggedError<
  SchemesUnreadable,
  Brand.Brand<'SchemesUnreadable'>
>()('SchemesUnreadable', {
  directory: Schema.String,
  reason: Schema.String,
}) {}
