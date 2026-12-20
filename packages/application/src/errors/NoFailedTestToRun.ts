import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** `--last-failed` finds no test that failed in the last runs of the chosen runs and devices, among the filtered ones. */
export default class NoFailedTestToRun extends Schema.TaggedError<
  NoFailedTestToRun,
  Brand.Brand<'NoFailedTestToRun'>
>()('NoFailedTestToRun', {}) {}
