import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** The run's tests go on, but their attempts are no longer told as they finish: the results still come at its end. */
export default class LiveProgressLost extends Schema.TaggedClass<
  LiveProgressLost,
  Brand.Brand<'LiveProgressLost'>
>()('LiveProgressLost', {
  reason: Schema.NonEmptyString,
}) {}
