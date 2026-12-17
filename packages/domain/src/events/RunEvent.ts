import * as Schema from 'effect/Schema'
import RunFinished from './RunFinished'
import TestAttempted from './TestAttempted'

const RunEvent = Schema.Union([TestAttempted, RunFinished]).annotate({ identifier: 'RunEvent' })
type RunEvent = typeof RunEvent.Type

export default RunEvent
