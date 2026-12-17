import type * as Brand from 'effect/Brand'
import { CliError } from 'effect/cli'
import * as Runtime from 'effect/Runtime'
import * as Schema from 'effect/Schema'

/** xct ran nothing: what the user wrote cannot be tested as it is. 78 is `EX_CONFIG` of `sysexits.h`. */
export default class RunRefused extends Schema.TaggedError<RunRefused, Brand.Brand<'RunRefused'>>()(
  'RunRefused',
  {
    reason: Schema.String,
  },
) {
  override get [CliError.userMessage]() {
    return this.reason
  }

  override readonly [Runtime.errorExitCode] = 78
}
