import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** The configuration asks for what the Swift xct does and this one does not do yet: docs/tasks/port-the-rest-of-xct.md. */
export default class NotPortedYet extends Schema.TaggedError<
  NotPortedYet,
  Brand.Brand<'NotPortedYet'>
>()('NotPortedYet', {
  feature: Schema.String,
}) {}
