import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A log, folder or other file a run keeps could not be written, a full disk the usual reason: the run stops there. */
export default class ArtifactNotWritten extends Schema.TaggedError<
  ArtifactNotWritten,
  Brand.Brand<'ArtifactNotWritten'>
>()('ArtifactNotWritten', {
  file: Schema.NonEmptyString,
  reason: Schema.String,
}) {}
