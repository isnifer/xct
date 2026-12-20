import type * as Brand from 'effect/Brand'
import * as Runtime from 'effect/Runtime'
import * as Schema from 'effect/Schema'

/** `xct doctor` found problems; its checks already say which. 78 is `EX_CONFIG` of `sysexits.h`. */
export default class SetupNotReady extends Schema.TaggedError<
  SetupNotReady,
  Brand.Brand<'SetupNotReady'>
>()('SetupNotReady', { problems: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)) }) {
  override readonly [Runtime.errorExitCode] = 78

  override readonly [Runtime.errorReported] = false
}
