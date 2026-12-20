import type * as Brand from 'effect/Brand'
import { CliError } from 'effect/cli'
import * as Runtime from 'effect/Runtime'
import * as Schema from 'effect/Schema'
import DocumentReporter from '#cli/report/DocumentReporter'

/** The runs ended, but their report could not be written where `--output-file` says. 74 is `EX_IOERR` of `sysexits.h`. */
export default class ReportNotWritten extends Schema.TaggedError<
  ReportNotWritten,
  Brand.Brand<'ReportNotWritten'>
>()('ReportNotWritten', {
  reporter: DocumentReporter,
  file: Schema.NonEmptyString,
  reason: Schema.String,
}) {
  override get [CliError.userMessage]() {
    return `cannot write the ${this.reporter} report to ${this.file}: ${this.reason}`
  }

  override readonly [Runtime.errorExitCode] = 74
}
