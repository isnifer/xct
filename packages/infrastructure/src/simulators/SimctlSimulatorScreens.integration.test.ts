import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import SimulatorPool from '@xct/application/ports/SimulatorPool'
import SimulatorScreens from '@xct/application/ports/SimulatorScreens'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import bunProcessLocks from '#infrastructure/locks/bunProcessLocks'
import SimctlSimulatorPool from './SimctlSimulatorPool'
import SimctlSimulatorScreens from './SimctlSimulatorScreens'

const isOff = Bun.env.XCT_INTEGRATION === undefined
const BOOT_TIMEOUT = 300_000
/** Right after its boot, under load, a simulator can give no screen in time; `xct sim` then looks again. */
const CAPTURES_AFTER_BOOT = 5
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const IPHONE = {
  platform: 'iOS',
  model: 'iPhone 18 Pro',
  simulator: 'xct Screens iPhone',
} as const

layer(BunServices.layer, { excludeTestServices: true })(
  'SimctlSimulatorScreens on this Mac',
  it => {
    it.effect.skipIf(isOff)(
      'shows the copy another xct tests on, not the simulator booted outside xct, and gives its screen as a PNG',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const caches = yield* fileSystem.makeTempDirectoryScoped()
          const pool = yield* SimulatorPool.pipe(
            Effect.provide(SimctlSimulatorPool.pipe(Layer.provide(bunProcessLocks(caches)))),
          )
          const screens = yield* SimulatorScreens.pipe(
            Effect.provide(SimctlSimulatorScreens.pipe(Layer.provide(bunProcessLocks(caches)))),
          )
          const listed: { devices: Record<string, Array<{ name: string; udid: string }>> } =
            JSON.parse(
              Bun.spawnSync([
                'xcrun',
                'simctl',
                'list',
                '-j',
                'devices',
                'available',
              ]).stdout.toString(),
            )
          const own = {
            udid:
              Object.values(listed.devices)
                .flat()
                .find(device => device.name === IPHONE.simulator)?.udid
              ?? Bun.spawnSync(['xcrun', 'simctl', 'create', IPHONE.simulator, IPHONE.model])
                .stdout.toString()
                .trim(),
          }
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              Bun.spawnSync(['xcrun', 'simctl', 'shutdown', own.udid])
              Bun.spawnSync([
                'xcrun',
                'simctl',
                'delete',
                IPHONE.simulator,
                `${IPHONE.simulator} 2`,
              ])
            }),
          )
          Bun.spawnSync(['xcrun', 'simctl', 'bootstatus', own.udid, '-b'])
          const outsideXct = yield* screens.findShown(IPHONE, 1)

          const copy = yield* pool.reserve({ name: 'iphone', ...IPHONE }, [])
          Bun.spawnSync(['xcrun', 'simctl', 'bootstatus', copy.udid, '-b'])
          const first = yield* screens.findShown(IPHONE, 1)
          const second = yield* screens.findShown(IPHONE, 2)
          const png =
            first === null
              ? null
              : yield* screens.capture(first.udid).pipe(
                  Effect.repeat({
                    until: taken => taken !== null,
                    times: CAPTURES_AFTER_BOOT - 1,
                  }),
                )

          expect([
            outsideXct,
            first,
            second,
            png === null ? null : Array.from(png.slice(0, 8)),
          ]).toStrictEqual([
            { udid: own.udid, name: 'xct Screens iPhone' },
            { udid: copy.udid, name: 'xct Screens iPhone 2' },
            null,
            PNG_SIGNATURE,
          ])
        }),
      BOOT_TIMEOUT,
    )
  },
)
