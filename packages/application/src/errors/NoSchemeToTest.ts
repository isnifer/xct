import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A project, workspace or package `xct init` was asked to test has no scheme xcodebuild can see. */
export default class NoSchemeToTest extends Schema.TaggedError<
  NoSchemeToTest,
  Brand.Brand<'NoSchemeToTest'>
>()('NoSchemeToTest', {
  path: Schema.String,
}) {}
