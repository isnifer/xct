import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** `xct init` finds no Xcode project, workspace or Swift package in the directory or the two levels below it. */
export default class NoXcodeContainer extends Schema.TaggedError<
  NoXcodeContainer,
  Brand.Brand<'NoXcodeContainer'>
>()('NoXcodeContainer', {
  directory: Schema.String,
}) {}
