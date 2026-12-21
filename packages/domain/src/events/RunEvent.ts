import * as Schema from 'effect/Schema'
import LiveProgressLost from './LiveProgressLost'
import RunBuilding from './RunBuilding'
import RunFinished from './RunFinished'
import RunsPlanned from './RunsPlanned'
import RunStarted from './RunStarted'
import SimulatorCopyTaken from './SimulatorCopyTaken'
import SimulatorReserved from './SimulatorReserved'
import TestAttempted from './TestAttempted'
import TestsDiscovered from './TestsDiscovered'

const RunEvent = Schema.Union([
  RunsPlanned,
  RunStarted,
  RunBuilding,
  TestsDiscovered,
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
