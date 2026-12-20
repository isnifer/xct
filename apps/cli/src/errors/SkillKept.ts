import type * as Brand from 'effect/Brand'
import { CliError } from 'effect/cli'
import * as Runtime from 'effect/Runtime'
import * as Schema from 'effect/Schema'

/** `xct skill setup` left alone skills named xct that xct did not install, so those agents lack xct's skill. */
export default class SkillKept extends Schema.TaggedError<SkillKept, Brand.Brand<'SkillKept'>>()(
  'SkillKept',
  { directories: Schema.NonEmptyArray(Schema.String) },
) {
  override get [CliError.userMessage]() {
    return `${this.directories.join(', ')} not installed by xct, so left alone: run again with --force to replace it`
  }

  override readonly [Runtime.errorExitCode] = 1
}
