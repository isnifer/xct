import type Simulator from '@xct/application/config/Simulator'
import SimulatorModelMissing from '@xct/application/errors/SimulatorModelMissing'
import SimulatorRuntimeMissing from '@xct/application/errors/SimulatorRuntimeMissing'
import * as Effect from 'effect/Effect'
import type SimulatorCatalog from './SimulatorCatalog'

/**
 * The simulator a device tests on, on the newest runtime of its platform that matches its OS and has its model: the one
 * named as the device says, else the one named like the model (as Xcode names its own), created when missing.
 * Simulators with other names belong to someone else and are never taken. Copy 2 and on carry their number after the
 * name: `Team iPad 2`.
 */
export default function chooseSimulator(
  catalog: SimulatorCatalog,
  { platform, model, os, simulator }: typeof Simulator.Type,
  copy: number,
): Effect.Effect<
  | {
      readonly _tag: 'Existing'
      readonly udid: string
      readonly name: string
      readonly runtimeName: string
      readonly booted: boolean
    }
  | {
      readonly _tag: 'Create'
      readonly name: string
      readonly deviceType: string
      readonly runtime: string
      readonly runtimeName: string
    },
  SimulatorRuntimeMissing | SimulatorModelMissing
> {
  const installed = catalog.runtimes.filter(
    runtime => runtime.isAvailable && runtime.platform === platform,
  )
  const candidates = installed
    .filter(
      runtime => os === undefined || runtime.version === os || runtime.version.startsWith(`${os}.`),
    )
    .toSorted((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
  const runtime = candidates.find(candidate =>
    candidate.supportedDeviceTypes.some(type => type.name === model),
  )
  const type = runtime?.supportedDeviceTypes.find(candidate => candidate.name === model)

  if (candidates.length === 0) {
    return Effect.fail(
      new SimulatorRuntimeMissing({
        platform,
        os: os ?? null,
        installed: installed.map(each => each.version),
      }),
    )
  }
  if (runtime === undefined || type === undefined) {
    return Effect.fail(
      new SimulatorModelMissing({
        platform,
        os: os ?? null,
        model,
        models: [
          ...new Set(candidates.flatMap(each => each.supportedDeviceTypes.map(({ name }) => name))),
        ].toSorted(),
      }),
    )
  }
  const runtimeName = `${platform} ${runtime.version}`
  const name = copy === 1 ? (simulator ?? model) : `${simulator ?? model} ${copy}`
  const found = (catalog.devices[runtime.identifier] ?? []).find(
    device =>
      device.isAvailable && device.name === name && device.deviceTypeIdentifier === type.identifier,
  )

  return Effect.succeed(
    found === undefined
      ? {
          _tag: 'Create',
          name,
          deviceType: type.identifier,
          runtime: runtime.identifier,
          runtimeName,
        }
      : {
          _tag: 'Existing',
          udid: found.udid,
          name: found.name,
          runtimeName,
          booted: found.state === 'Booted',
        },
  )
}
