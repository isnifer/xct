import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import TestAttempt from '#domain/value-objects/TestAttempt'

/** A test of a run finished one attempt. */
export default class TestAttempted extends Schema.TaggedClass<
  TestAttempted,
  Brand.Brand<'TestAttempted'>
>()('TestAttempted', {
  attempt: TestAttempt,
}) {}
