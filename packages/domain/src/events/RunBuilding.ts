import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** A run hands its scheme to the test runner, which builds it before its tests; `run` names it, `unit · ipad`. */
export default class RunBuilding extends Schema.TaggedClass<
  RunBuilding,
  Brand.Brand<'RunBuilding'>
>()('RunBuilding', {
  run: Schema.NonEmptyString,
}) {}
