import SimulatorScreens from '@xct/application/ports/SimulatorScreens'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import ProcessLocks from '#infrastructure/locks/ProcessLocks'
import captureCommand from '#infrastructure/process/captureCommand'
import chooseSimulator from '#infrastructure/simulators/chooseSimulator'
import loadSimulatorCatalog from '#infrastructure/simulators/loadSimulatorCatalog'

/** simctl can hang on the screen of a simulator that is still booting. */
const SCREENSHOT_TIMEOUT = Duration.seconds(30)

/** Screens taken with `simctl io screenshot`, of the simulators other xct processes lock, as `SimctlSimulatorPool` does. */
const SimctlSimulatorScreens = Layer.effect(
  SimulatorScreens,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner
    const fileSystem = yield* FileSystem.FileSystem
    const locks = yield* ProcessLocks

    return SimulatorScreens.of({
      findShown: Effect.fn('SimctlSimulatorScreens.findShown')(function* (device, worker) {
        const catalog = yield* Effect.provideService(
          loadSimulatorCatalog,
          ChildProcessSpawner,
          spawner,
        )
        const booted: Array<{ readonly udid: string; readonly name: string }> = []
        for (let copy = 1; ; copy += 1) {
          const choice = yield* chooseSimulator(catalog, device, copy)
          if (choice._tag === 'Create') {
            break
          }
          if (choice.booted) {
            booted.push({ udid: choice.udid, name: choice.name })
          }
        }
        const tested = yield* Effect.filter(booted, simulator =>
          locks.isHeldElsewhere(`simulator ${simulator.udid}`),
        )
        return (
          tested[worker - 1] ?? (tested.length === 0 && worker === 1 ? (booted[0] ?? null) : null)
        )
      }),
      capture: Effect.fn('SimctlSimulatorScreens.capture')(
        function* (udid) {
          const file = yield* fileSystem.makeTempFileScoped({ suffix: '.png' })
          const taken = yield* captureCommand(
            ChildProcess.make('xcrun', ['simctl', 'io', udid, 'screenshot', '--type=png', file]),
          ).pipe(Effect.timeoutOption(SCREENSHOT_TIMEOUT))
          return Option.isSome(taken) && taken.value.exitCode === 0
            ? yield* fileSystem.readFile(file)
            : null
        },
        Effect.scoped,
        Effect.provideService(ChildProcessSpawner, spawner),
        Effect.orDie,
      ),
    })
  }),
)

export default SimctlSimulatorScreens
