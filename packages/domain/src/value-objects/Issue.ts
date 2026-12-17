import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import SourceLocation from './SourceLocation'

/** What went wrong: a failed expectation, a build error, a crash no test owns. */
export default class Issue extends Schema.Class<Issue, Brand.Brand<'Issue'>>('Issue')({
  message: Schema.NonEmptyString,
  location: Schema.NullOr(SourceLocation),
}) {}
