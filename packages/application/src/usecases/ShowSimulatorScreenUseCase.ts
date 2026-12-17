import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import NotASimulatorDevice from '#application/errors/NotASimulatorDevice'
import type SimulatorModelMissing from '#application/errors/SimulatorModelMissing'
import type SimulatorRuntimeMissing from '#application/errors/SimulatorRuntimeMissing'
import type XctConfigInvalid from '#application/errors/XctConfigInvalid'
import type XctConfigNotFound from '#application/errors/XctConfigNotFound'
import type XctConfigUnreadable from '#application/errors/XctConfigUnreadable'
import SimulatorScreens from '#application/ports/SimulatorScreens'
import XctConfigSource from '#application/ports/XctConfigSource'
import type ShowSimulatorScreenRequest from '#application/requests/ShowSimulatorScreenRequest'
import type SimulatorScreen from '#application/responses/SimulatorScreen'

/** The screen of a simulator device, looked at again each time the stream is pulled. */
export default class ShowSimulatorScreenUseCase extends Context.Service<
  ShowSimulatorScreenUseCase,
  {
    readonly execute: (
      request: ShowSimulatorScreenRequest,
    ) => Effect.Effect<
      Stream.Stream<SimulatorScreen, SimulatorRuntimeMissing | SimulatorModelMissing>,
      XctConfigNotFound | XctConfigUnreadable | XctConfigInvalid | NotASimulatorDevice
    >
  }
>()('@xct/application/usecases/ShowSimulatorScreenUseCase') {
  static readonly layer = Layer.effect(
    ShowSimulatorScreenUseCase,
    Effect.gen(function* () {
      const configSource = yield* XctConfigSource
      const screens = yield* SimulatorScreens

      return ShowSimulatorScreenUseCase.of({
        execute: Effect.fn('ShowSimulatorScreenUseCase.execute')(function* ({
          start,
          device,
          worker,
        }: ShowSimulatorScreenRequest) {
          const { config } = yield* configSource.find(start)
          const simulators = config.simulators ?? {}
          const simulator = simulators[device]
          if (simulator === undefined) {
            return yield* new NotASimulatorDevice({
              device,
              simulators: Object.keys(simulators),
            })
          }
          return Stream.fromEffectRepeat(
            Effect.gen(function* () {
              const shown = yield* screens.findShown(simulator, worker)
              if (shown === null) {
                return { _tag: 'NotBooted' } as const
              }
              const png = yield* screens.capture(shown.udid)
              return png === null
                ? ({ _tag: 'NoScreen', simulator: shown.name } as const)
                : ({ _tag: 'Screen', simulator: shown.name, png } as const)
            }),
          )
        }),
      })
    }),
  )
}
