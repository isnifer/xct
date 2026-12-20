import type * as Brand from 'effect/Brand'
import { CliError } from 'effect/cli'
import * as Runtime from 'effect/Runtime'
import * as Schema from 'effect/Schema'

/** The skill file of an agent could not be read, written or removed. 74 is `EX_IOERR` of `sysexits.h`. */
export default class SkillFileRefused extends Schema.TaggedError<
  SkillFileRefused,
  Brand.Brand<'SkillFileRefused'>
>()('SkillFileRefused', {
  file: Schema.NonEmptyString,
  operation: Schema.Literals(['read', 'write', 'remove']),
  reason: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return `cannot ${this.operation} ${this.file}: ${this.reason}`
  }

  override readonly [Runtime.errorExitCode] = 74
}
