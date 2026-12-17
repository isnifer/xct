import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/**
 * The chosen runs test on none of the chosen devices: `devices` are the ones named with `--device`, and none means
 * every device but the physical ones, which only `--physical` adds.
 */
export default class NothingToTest extends Schema.TaggedError<
  NothingToTest,
  Brand.Brand<'NothingToTest'>
>()('NothingToTest', {
  devices: Schema.Array(Schema.String),
}) {}
