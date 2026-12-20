import type * as Brand from 'effect/Brand'
import { CliError } from 'effect/cli'
import * as Runtime from 'effect/Runtime'
import * as Schema from 'effect/Schema'

/** A log or another file of a run could not be written, and the runs stopped there. 74 is `EX_IOERR` of `sysexits.h`. */
export default class FileNotWritten extends Schema.TaggedError<
  FileNotWritten,
  Brand.Brand<'FileNotWritten'>
>()('FileNotWritten', {
  file: Schema.NonEmptyString,
  reason: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return `cannot write ${this.file}: ${this.reason}`
  }

  override readonly [Runtime.errorExitCode] = 74
}
