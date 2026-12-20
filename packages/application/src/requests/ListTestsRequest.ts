import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** List the tests of the runs the configuration names, as the command line chooses them. */
export default class ListTestsRequest extends Schema.Class<
  ListTestsRequest,
  Brand.Brand<'ListTestsRequest'>
>('ListTestsRequest')({
  /** The directory xct starts in; the nearest `xct.config.ts` in it or above it is the configuration. */
  start: Schema.NonEmptyString,
  /** The runs to list; none means every run. */
  runs: Schema.Array(Schema.String),
  /** The devices a run may build for; none means every device of the runs but the physical ones. */
  devices: Schema.Array(Schema.String),
  /** Add the physical devices of the runs when no device is named. */
  physical: Schema.Boolean,
  /** Only the tests whose `Target/Suite/test()` contains one of these; none means every test. */
  filters: Schema.Array(Schema.String),
  /** Arguments for xcodebuild after the run's own. */
  xcodebuildArgs: Schema.Array(Schema.String),
}) {}
