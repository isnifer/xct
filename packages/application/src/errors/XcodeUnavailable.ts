import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** xcodebuild or xcresulttool cannot say which Xcode this Mac uses: none is installed or selected. */
export default class XcodeUnavailable extends Schema.TaggedError<
  XcodeUnavailable,
  Brand.Brand<'XcodeUnavailable'>
>()('XcodeUnavailable', {
  reason: Schema.String,
}) {}
