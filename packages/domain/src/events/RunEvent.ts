import * as Schema from 'effect/Schema'
import LiveProgressLost from './LiveProgressLost'
import RunFinished from './RunFinished'
import SimulatorCopyTaken from './SimulatorCopyTaken'
import SimulatorReserved from './SimulatorReserved'
import TestAttempted from './TestAttempted'

const RunEvent = Schema.Union([
  TestAttempted,
  LiveProgressLost,
  RunFinished,
  SimulatorCopyTaken,
  SimulatorReserved,
]).annotate({
  identifier: 'RunEvent',
})
type RunEvent = typeof RunEvent.Type

export default RunEvent
