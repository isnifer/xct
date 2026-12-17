import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

const Position = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

/** A place in a source file, its line and column counted from 1 as Xcode shows them. */
export default class SourceLocation extends Schema.Class<
  SourceLocation,
  Brand.Brand<'SourceLocation'>
>('SourceLocation')({
  file: Schema.NonEmptyString,
  line: Position,
  column: Schema.NullOr(Position),
}) {}
