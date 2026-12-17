import * as Schema from 'effect/Schema'
import LiveProgressLost from './LiveProgressLost'
import RunFinished from './RunFinished'
import SimulatorCopyTaken from './SimulatorCopyTaken'
import TestAttempted from './TestAttempted'

const RunEvent = Schema.Union([
  TestAttempted,
  LiveProgressLost,
  RunFinished,
  SimulatorCopyTaken,
]).annotate({
  identifier: 'RunEvent',
})
type RunEvent = typeof RunEvent.Type

export default RunEvent
