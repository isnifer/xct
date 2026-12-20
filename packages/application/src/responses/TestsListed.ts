import Issue from '@xct/domain/value-objects/Issue'
import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/**
 * The test runner built a scheme and listed its tests: `Target/Suite/test()` of each, in the order xcodebuild lists them,
 * only those a filter of the request matches; what went wrong while listing, such as a runner that died; and the log of
 * the listing.
 */
export default class TestsListed extends Schema.TaggedClass<
  TestsListed,
  Brand.Brand<'TestsListed'>
>()('TestsListed', {
  buildDuration: Schema.Duration,
  identifiers: Schema.Array(Schema.NonEmptyString),
  errors: Schema.Array(Issue),
  log: Schema.NonEmptyString,
}) {}
