import RunReport from '@xct/domain/entities/RunReport'
import * as Schema from 'effect/Schema'

/** What listing a run gave: its tests, `Target/Suite/test()` of each, or the report of a run that could not list them. */
const RunListing = Schema.Union([
  Schema.TaggedStruct('Listed', {
    name: Schema.NonEmptyString,
    identifiers: Schema.Array(Schema.NonEmptyString),
  }),
  Schema.TaggedStruct('NotListed', { report: RunReport }),
]).annotate({ identifier: 'RunListing' })
type RunListing = typeof RunListing.Type

export default RunListing
