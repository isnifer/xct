import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import SimulatorPool from '@xct/application/ports/SimulatorPool'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import bunProcessLocks from '#infrastructure/locks/bunProcessLocks'
import SimulatorCatalog from '#infrastructure/simulators/SimulatorCatalog'
import SimctlSimulatorPool from './SimctlSimulatorPool'

const isOff = Bun.env.XCT_INTEGRATION === undefined
const SIMULATOR = 'xct Settings iPhone'
const POSTERS_SIMULATOR = 'xct Posters iPhone'
const POSTER_VERSION =
  'Library/Application Support/PRBPosterExtensionDataStore/61/Extensions/com.apple.MercuryPoster/descriptors/DA937F5B-83EC-4172-A136-FA7D9BDD4E43/versions/1'
const POSTER_SNAPSHOT = `${POSTER_VERSION}/scratch/SnapshotCache.cachedb/PosterSnapshotCache.bundle/SnapshotBundles/F9C6485A-B8BC-4188-B853-0972A50A97B5/Snapshot.pks/Resources/Composite.atx`
const POSTER_CONFIGURATION = `${POSTER_VERSION}/Configuration.plist`
const MUON_STATUS_BAR_TIME = '2026-12-14T05:41:00.000Z'
const BOOT_AND_SET_UP_TIMEOUT = 300_000
const SETTLED = Duration.seconds(10)
const RESTRICTION_FILES = [
  'Containers/Shared/SystemGroup/systemgroup.com.apple.configurationprofiles/Library/ConfigurationProfiles/UserSettings.plist',
  'Library/UserConfigurationProfiles/EffectiveUserSettings.plist',
  'Library/UserConfigurationProfiles/PublicInfo/PublicEffectiveUserSettings.plist',
]

const decodeCatalog = Schema.decodeUnknownEffect(Schema.fromJsonString(SimulatorCatalog))
const read = (...command: ReadonlyArray<string>) =>
  Effect.sync(() =>
    Bun.spawnSync([...command])
      .stdout.toString()
      .trim(),
  )
const deviceOf = (udid: string) =>
  Effect.flatMap(read('xcrun', 'simctl', 'list', '-j', 'devices', 'runtimes'), json =>
    Effect.map(decodeCatalog(json), catalog =>
      Object.values(catalog.devices)
        .flat()
        .find(device => device.udid === udid),
    ),
  )

layer(BunServices.layer, { excludeTestServices: true })('SimctlSimulatorPool on this Mac', it => {
  it.effect.skipIf(isOff)(
    'sets a simulator up as muon-tv asks, and shuts it down when the scope closes',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const caches = yield* fileSystem.makeTempDirectoryScoped()
        const udids: Array<string> = []

        const seen = yield* Effect.gen(function* () {
          const pool = yield* SimulatorPool
          const { udid } = yield* pool.reserve(
            {
              name: 'iphone',
              platform: 'iOS',
              model: 'iPhone 18 Pro',
              simulator: SIMULATOR,
              settings: {
                hardwareKeyboard: false,
                passwordAutoFill: false,
                statusBar: {
                  time: MUON_STATUS_BAR_TIME,
                  batteryState: 'charged',
                  batteryLevel: 100,
                },
                reduceMotion: true,
                logging: { 'com.apple.dt.xctest': 'off' },
              },
            },
            [],
          )
          udids.push(udid)
          const device = yield* deviceOf(udid)

          return {
            state: device?.state,
            passwordAutoFill: yield* Effect.forEach(
              RESTRICTION_FILES,
              file =>
                read(
                  'plutil',
                  '-extract',
                  'restrictedBool.allowPasswordAutoFill.value',
                  'raw',
                  `${device?.dataPath}/${file}`,
                ),
              { concurrency: 1 },
            ),
            reduceMotion: yield* read(
              'xcrun',
              'simctl',
              'spawn',
              udid,
              'defaults',
              'read',
              'com.apple.Accessibility',
              'ReduceMotionEnabled',
            ),
            logging: yield* read(
              'xcrun',
              'simctl',
              'spawn',
              udid,
              'log',
              'config',
              '--subsystem',
              'com.apple.dt.xctest',
              '--status',
            ),
            statusBar: yield* read('xcrun', 'simctl', 'status_bar', udid, 'list'),
            hardwareKeyboard: yield* read(
              'defaults',
              'read',
              'com.apple.iphonesimulator',
              'DevicePreferences',
            ),
          }
        }).pipe(
          Effect.scoped,
          Effect.provide(SimctlSimulatorPool.pipe(Layer.provide(bunProcessLocks(caches)))),
        )
        const [udid] = udids
        const after = yield* deviceOf(udid ?? '')

        expect([
          seen.state,
          seen.passwordAutoFill,
          seen.reduceMotion,
          seen.logging,
          seen.statusBar.split('\n').slice(2),
          seen.hardwareKeyboard.includes(`"${udid}" =     {\n        ConnectHardwareKeyboard = 0;`),
          after?.state,
        ]).toStrictEqual([
          'Booted',
          ['false', 'false', 'false'],
          '1',
          expect.stringContaining('OFF'),
          [
            `Time: ${new Date(MUON_STATUS_BAR_TIME).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`,
            'Battery State: 2, Battery Level: 100, Not Charging: 0',
          ],
          true,
          'Shutdown',
        ])
      }).pipe(
        Effect.ensuring(Effect.sync(() => Bun.spawnSync(['xcrun', 'simctl', 'delete', SIMULATOR]))),
      ),
    BOOT_AND_SET_UP_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'drops the wallpaper snapshots a simulator piled up over its boots before it takes the simulator, and keeps its wallpaper',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const caches = yield* fileSystem.makeTempDirectoryScoped()
        const udid = yield* read(
          'xcrun',
          'simctl',
          'create',
          POSTERS_SIMULATOR,
          'com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro',
        )
        const dataPath = (yield* deviceOf(udid))?.dataPath
        expect(dataPath).toBeDefined()
        for (const file of [POSTER_SNAPSHOT, POSTER_CONFIGURATION]) {
          const path = `${dataPath}/${file}`
          yield* fileSystem.makeDirectory(path.slice(0, path.lastIndexOf('/')), { recursive: true })
          yield* fileSystem.writeFileString(path, 'poster')
        }

        yield* Effect.gen(function* () {
          const pool = yield* SimulatorPool
          yield* pool.reserve(
            {
              name: 'iphone',
              platform: 'iOS',
              model: 'iPhone 18 Pro',
              simulator: POSTERS_SIMULATOR,
            },
            [],
          )
        }).pipe(
          Effect.scoped,
          Effect.provide(SimctlSimulatorPool.pipe(Layer.provide(bunProcessLocks(caches)))),
        )

        expect([
          yield* fileSystem.exists(`${dataPath}/${POSTER_VERSION}/scratch/SnapshotCache.cachedb`),
          yield* fileSystem.exists(`${dataPath}/${POSTER_CONFIGURATION}`),
        ]).toStrictEqual([false, true])
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => Bun.spawnSync(['xcrun', 'simctl', 'delete', POSTERS_SIMULATOR])),
        ),
      ),
    BOOT_AND_SET_UP_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'keeps Reduce Motion on a simulator whose first boot resets the accessibility settings',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const caches = yield* fileSystem.makeTempDirectoryScoped()

        const reduceMotion = yield* Effect.gen(function* () {
          const pool = yield* SimulatorPool
          const { udid } = yield* pool.reserve(
            {
              name: 'iphone',
              platform: 'iOS',
              model: 'iPhone 18 Pro',
              os: '27.3',
              simulator: SIMULATOR,
              settings: { reduceMotion: true },
            },
            [],
          )
          yield* Effect.sleep(SETTLED)
          return yield* read(
            'xcrun',
            'simctl',
            'spawn',
            udid,
            'defaults',
            'read',
            'com.apple.Accessibility',
            'ReduceMotionEnabled',
          )
        }).pipe(
          Effect.scoped,
          Effect.provide(SimctlSimulatorPool.pipe(Layer.provide(bunProcessLocks(caches)))),
        )

        expect(reduceMotion).toBe('1')
      }).pipe(
        Effect.ensuring(Effect.sync(() => Bun.spawnSync(['xcrun', 'simctl', 'delete', SIMULATOR]))),
      ),
    BOOT_AND_SET_UP_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'applies logging levels to every simulator copy it creates',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const caches = yield* fileSystem.makeTempDirectoryScoped()
        const device = {
          name: 'iphone',
          platform: 'iOS' as const,
          model: 'iPhone 18 Pro',
          simulator: SIMULATOR,
          settings: { logging: { 'com.apple.dt.xctest': 'off' as const } },
        }

        const statuses = yield* Effect.gen(function* () {
          const pool = yield* SimulatorPool
          const first = yield* pool.reserve(device, [])
          const second = yield* pool.reserve(device, [first.udid])
          return yield* Effect.forEach(
            [first.udid, second.udid],
            udid =>
              read(
                'xcrun',
                'simctl',
                'spawn',
                udid,
                'log',
                'config',
                '--subsystem',
                'com.apple.dt.xctest',
                '--status',
              ),
            { concurrency: 1 },
          )
        }).pipe(
          Effect.scoped,
          Effect.provide(SimctlSimulatorPool.pipe(Layer.provide(bunProcessLocks(caches)))),
        )

        expect(statuses).toStrictEqual([
          expect.stringContaining('OFF'),
          expect.stringContaining('OFF'),
        ])
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            Bun.spawnSync(['xcrun', 'simctl', 'delete', SIMULATOR])
            Bun.spawnSync(['xcrun', 'simctl', 'delete', `${SIMULATOR} 2`])
          }),
        ),
      ),
    BOOT_AND_SET_UP_TIMEOUT,
  )
})
