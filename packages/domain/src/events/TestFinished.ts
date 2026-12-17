import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import TestResult from '#domain/entities/TestResult'

/** A test of a run finished one attempt: a retried test finishes once per attempt. */
export default class TestFinished extends Schema.TaggedClass<
  TestFinished,
  Brand.Brand<'TestFinished'>
>()('TestFinished', {
  result: TestResult,
}) {}
