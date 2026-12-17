import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import RunReport from '#domain/entities/RunReport'

export default class RunFinished extends Schema.TaggedClass<
  RunFinished,
  Brand.Brand<'RunFinished'>
>()('RunFinished', {
  report: RunReport,
}) {}
