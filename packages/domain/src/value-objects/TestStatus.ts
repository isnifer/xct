import * as Schema from 'effect/Schema'

const TestStatus = Schema.Literals(['passed', 'failed', 'skipped']).annotate({
  identifier: 'TestStatus',
})
type TestStatus = typeof TestStatus.Type

export default TestStatus
