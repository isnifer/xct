import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** `--run` names a run the configuration does not have. */
export default class UnknownRun extends Schema.TaggedError<UnknownRun, Brand.Brand<'UnknownRun'>>()(
  'UnknownRun',
  {
    run: Schema.String,
    runs: Schema.Array(Schema.String),
  },
) {}
