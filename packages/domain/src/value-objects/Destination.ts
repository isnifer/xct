import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** Where a run tests: the `-destination` xcodebuild takes, and how the report names it, `iphone · Team iPhone · iOS 27.0`. */
export default class Destination extends Schema.Class<Destination, Brand.Brand<'Destination'>>(
  'Destination',
)({
  argument: Schema.NonEmptyString,
  label: Schema.NonEmptyString,
}) {}
