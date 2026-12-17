import TestResult from '@xct/domain/entities/TestResult'
import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** The test runner finished one attempt of a test. */
export default class TestAttempted extends Schema.TaggedClass<
  TestAttempted,
  Brand.Brand<'TestAttempted'>
>()('TestAttempted', {
  result: TestResult,
}) {}
