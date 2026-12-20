import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A run starts on its device, before it takes the simulators of its workers; `run` names it, `unit · ipad`. */
export default class RunStarted extends Schema.TaggedClass<RunStarted, Brand.Brand<'RunStarted'>>()(
  'RunStarted',
  {
    run: Schema.NonEmptyString,
    device: Schema.NonEmptyString,
  },
) {}
