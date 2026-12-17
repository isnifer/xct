import * as Effect from 'effect/Effect'
import type TestRun from '#application/config/TestRun'
import type XctConfig from '#application/config/XctConfig'
import NothingToTest from '#application/errors/NothingToTest'
import UnknownDevice from '#application/errors/UnknownDevice'
import UnknownRun from '#application/errors/UnknownRun'

type Config = typeof XctConfig.Type
export type Device =
  | { readonly kind: 'mac'; readonly name: string }
  | ({ readonly kind: 'simulator'; readonly name: string } & NonNullable<
      Config['simulators']
    >[string])
  | ({ readonly kind: 'physical'; readonly name: string } & NonNullable<
      Config['physicalDevices']
    >[string])

/**
 * The runs to make, each on each of its chosen devices, in the order of the configuration. Named devices are exactly
 * the devices; without them a run tests on its Macs and simulators, and on its physical devices only with `physical`.
 */
export default function chooseSteps(
  config: Config,
  choice: {
    readonly runs: ReadonlyArray<string>
    readonly devices: ReadonlyArray<string>
    readonly physical: boolean
  },
): Effect.Effect<
  ReadonlyArray<{ readonly run: typeof TestRun.Type; readonly device: Device }>,
  UnknownRun | UnknownDevice | NothingToTest
> {
  const devices = new Map<string, Device>([
    ...Object.keys(config.macs ?? {}).map(name => [name, { kind: 'mac', name }] as const),
    ...Object.entries(config.simulators ?? {}).map(
      ([name, simulator]) => [name, { kind: 'simulator', name, ...simulator }] as const,
    ),
    ...Object.entries(config.physicalDevices ?? {}).map(
      ([name, device]) => [name, { kind: 'physical', name, ...device }] as const,
    ),
  ])
  const runNames = config.runs.map(run => run.name)
  const unknownRun = choice.runs.find(name => !runNames.includes(name))
  const unknownDevice = choice.devices.find(name => !devices.has(name))
  const steps = config.runs
    .filter(run => choice.runs.length === 0 || choice.runs.includes(run.name))
    .flatMap(run =>
      run.devices
        .flatMap(name => devices.get(name) ?? [])
        .filter(device =>
          choice.devices.length > 0
            ? choice.devices.includes(device.name)
            : device.kind !== 'physical' || choice.physical,
        )
        .map(device => ({ run, device })),
    )

  if (unknownRun !== undefined) {
    return Effect.fail(new UnknownRun({ run: unknownRun, runs: runNames }))
  }
  if (unknownDevice !== undefined) {
    return Effect.fail(
      new UnknownDevice({
        device: unknownDevice,
        devices: [...devices.keys()].toSorted((a, b) => a.localeCompare(b)),
      }),
    )
  }
  return steps.length > 0
    ? Effect.succeed(steps)
    : Effect.fail(new NothingToTest({ devices: choice.devices }))
}
