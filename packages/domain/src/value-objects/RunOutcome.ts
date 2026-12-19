import * as Schema from 'effect/Schema'

const RunOutcome = Schema.Literals([
  'passed',
  'failed',
  'buildFailed',
  'noTests',
  'cancelled',
  'interrupted',
]).annotate({ identifier: 'RunOutcome' })
type RunOutcome = typeof RunOutcome.Type

export default RunOutcome
