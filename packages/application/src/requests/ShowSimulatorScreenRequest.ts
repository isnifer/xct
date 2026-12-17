import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** Show the screen of a simulator device of the configuration. */
export default class ShowSimulatorScreenRequest extends Schema.Class<
  ShowSimulatorScreenRequest,
  Brand.Brand<'ShowSimulatorScreenRequest'>
>('ShowSimulatorScreenRequest')({
  /** The directory xct starts in; the nearest `xct.config.ts` in it or above it is the configuration. */
  start: Schema.NonEmptyString,
  device: Schema.NonEmptyString,
  /** Which of the simulators a run with workers tests on, from 1 in copy order. */
  worker: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
}) {}
