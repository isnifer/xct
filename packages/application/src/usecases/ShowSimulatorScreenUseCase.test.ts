import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import decodeXctConfig from '#application/config/decodeXctConfig'
import NotASimulatorDevice from '#application/errors/NotASimulatorDevice'
import SimulatorScreens from '#application/ports/SimulatorScreens'
import XctConfigSource from '#application/ports/XctConfigSource'
import ShowSimulatorScreenRequest from '#application/requests/ShowSimulatorScreenRequest'
import ShowSimulatorScreenUseCase from './ShowSimulatorScreenUseCase'

const PNG = new Uint8Array([137, 80, 78, 71])
const CONFIG = {
  macs: { mac: {} },
  simulators: {
    phone: { platform: 'iOS', model: 'iPhone 18 Pro' },
    tv: { platform: 'tvOS', model: 'Apple TV 4K (3rd generation)' },
  },
  runs: [{ name: 'ui', scheme: 'App', devices: ['mac', 'phone', 'tv'] }],
}

const showScreen = (
  device: string,
  worker: number,
  looks: ReadonlyArray<{ readonly udid: string; readonly name: string } | null>,
  captures: ReadonlyArray<Uint8Array | null>,
) => {
  const asked: Array<{ model: string; worker: number }> = []
  const remainingLooks = [...looks]
  const remainingCaptures = [...captures]
  const screens = ShowSimulatorScreenUseCase.use(useCase =>
    useCase.execute(ShowSimulatorScreenRequest.make({ start: '/work/App', device, worker })),
  ).pipe(
    Effect.provide(
      ShowSimulatorScreenUseCase.layer.pipe(
        Layer.provide([
          Layer.succeed(XctConfigSource, {
            find: () =>
              Effect.map(decodeXctConfig(CONFIG, '/work/xct.config.ts'), config => ({
                file: '/work/xct.config.ts',
                directory: '/work',
                config,
              })).pipe(Effect.orDie),
          }),
          Layer.succeed(SimulatorScreens, {
            findShown: (simulator, shownWorker) =>
              Effect.sync(() => {
                asked.push({ model: simulator.model, worker: shownWorker })
                return remainingLooks.shift() ?? null
              }),
            capture: () => Effect.sync(() => remainingCaptures.shift() ?? null),
          }),
        ]),
      ),
    ),
  )
  return { screens, asked }
}

describe(ShowSimulatorScreenUseCase, () => {
  it.effect('looks again on each pull: not booted, then no screen in time, then the screen', () =>
    Effect.gen(function* () {
      const iPhone = { udid: 'A1', name: 'iPhone 18 Pro 2' }
      const { screens, asked } = showScreen('phone', 2, [null, iPhone, iPhone], [null, PNG])

      const shown = yield* Stream.runCollect(Stream.take(yield* screens, 3))

      expect([shown, asked]).toStrictEqual([
        [
          { _tag: 'NotBooted' },
          { _tag: 'NoScreen', simulator: 'iPhone 18 Pro 2' },
          { _tag: 'Screen', simulator: 'iPhone 18 Pro 2', png: PNG },
        ],
        Array.from({ length: 3 }, () => ({ model: 'iPhone 18 Pro', worker: 2 })),
      ])
    }),
  )

  it.effect(
    'refuses a device that is no simulator of the configuration, naming the simulators',
    () =>
      Effect.gen(function* () {
        const { screens } = showScreen('mac', 1, [], [])

        expect(yield* Effect.flip(screens)).toStrictEqual(
          new NotASimulatorDevice({ device: 'mac', simulators: ['phone', 'tv'] }),
        )
      }),
  )
})
