import * as Schema from 'effect/Schema'
import RunFinished from './RunFinished'
import TestFinished from './TestFinished'

const RunEvent = Schema.Union([TestFinished, RunFinished]).annotate({ identifier: 'RunEvent' })
type RunEvent = typeof RunEvent.Type

export default RunEvent
