import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import TestId from './TestId'
import TestStatus from './TestStatus'

/**
 * One attempt of a test as the run reports it while it goes: no issues, which only the finished run knows. A retried
 * test and each call of a parameterized test are attempts of the same test.
 */
export default class TestAttempt extends Schema.TaggedClass<
  TestAttempt,
  Brand.Brand<'TestAttempt'>
>()('TestAttempt', {
  id: TestId,
  status: TestStatus,
  duration: Schema.Duration,
}) {}
