import SimulatorCopyTaken from '@xct/domain/events/SimulatorCopyTaken'
import SimulatorReserved from '@xct/domain/events/SimulatorReserved'
import Destination from '@xct/domain/value-objects/Destination'
import * as Effect from 'effect/Effect'
import type { Device } from '#application/config/chooseSteps'
import SimulatorPool from '#application/ports/SimulatorPool'
import RunEvents from '#application/services/RunEvents'

/**
 * The next destination of a device: a Mac and a physical device have one, a simulator gives a copy each time, added to
 * `taken`, and says which one it reserved.
 */
const reserveDestination = Effect.fn('reserveDestination')(function* (
  device: Device,
  taken: Array<string>,
) {
  if (device.kind === 'mac') {
    return Destination.make({ argument: 'platform=macOS', label: 'macOS' })
  }
  if (device.kind === 'physical') {
    return Destination.make({
      argument: `id=${device.udid}`,
      label: `physical ${device.platform} device`,
    })
  }
  const simulators = yield* SimulatorPool
  const events = yield* RunEvents
  const reserved = yield* simulators.reserve(device, taken)
  yield* events.publishAll([
    ...(reserved.copyOf !== null && taken.length === 0
      ? [
          SimulatorCopyTaken.make({
            device: device.name,
            simulator: reserved.copyOf,
            copy: reserved.name,
          }),
        ]
      : []),
    SimulatorReserved.make({
      device: device.name,
      simulator: reserved.name,
      worker: taken.length + 1,
    }),
  ])
  taken.push(reserved.udid)
  return reserved.destination
})

export default reserveDestination
