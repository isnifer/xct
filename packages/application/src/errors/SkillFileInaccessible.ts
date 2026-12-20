import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A file of xct's skill in an agent's skill directory could not be read, written or removed. */
export default class SkillFileInaccessible extends Schema.TaggedError<
  SkillFileInaccessible,
  Brand.Brand<'SkillFileInaccessible'>
>()('SkillFileInaccessible', {
  file: Schema.String,
  operation: Schema.Literals(['read', 'write', 'remove']),
  reason: Schema.String,
}) {}
