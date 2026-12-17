import * as Schema from 'effect/Schema'

/** `expectedFailure`: the test failed where it says it will (`XCTExpectFailure`, `withKnownIssue`), which is no failure. */
const TestStatus = Schema.Literals(['passed', 'failed', 'expectedFailure', 'skipped']).annotate({
  identifier: 'TestStatus',
})
type TestStatus = typeof TestStatus.Type

export default TestStatus
