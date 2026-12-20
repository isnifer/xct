import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import decodeXctConfig from '#application/config/decodeXctConfig'
import PairedDevicesUnreadable from '#application/errors/PairedDevicesUnreadable'
import SchemesUnreadable from '#application/errors/SchemesUnreadable'
import SimulatorModelMissing from '#application/errors/SimulatorModelMissing'
import XcodeUnavailable from '#application/errors/XcodeUnavailable'
import XctConfigInvalid from '#application/errors/XctConfigInvalid'
import PairedDevices from '#application/ports/PairedDevices'
import SchemeCatalog from '#application/ports/SchemeCatalog'
import SimulatorPool from '#application/ports/SimulatorPool'
import XcodeToolchain from '#application/ports/XcodeToolchain'
import XctConfigSource from '#application/ports/XctConfigSource'
import CheckSetupUseCase from './CheckSetupUseCase'

const FILE = '/work/xct.config.ts'
const XCODE = { version: 'Xcode 27.3', major: 27, givesSourceLocations: true }
const PAIRED = [
  { udid: 'PHONE', name: 'Team iPhone', platform: 'iOS', connected: true },
  { udid: 'TV', name: 'Living Room', platform: 'tvOS', connected: false },
  { udid: 'WATCH', name: 'Team Watch', platform: 'watchOS', connected: true },
]

const checkSetup = ({
  config,
  xcode = Effect.succeed(XCODE),
  paired = Effect.succeed(PAIRED),
  existing = ['/work', '/work/App.xcodeproj'],
  schemes = () => Effect.succeed(['App']),
}: {
  config: object
  xcode?: Effect.Effect<typeof XCODE, XcodeUnavailable>
  paired?: Effect.Effect<typeof PAIRED, PairedDevicesUnreadable>
  existing?: ReadonlyArray<string>
  schemes?: (directory: string) => Effect.Effect<ReadonlyArray<string>, SchemesUnreadable>
}) =>
  CheckSetupUseCase.use(useCase => useCase.execute('/work/App')).pipe(
    Effect.provide(
      CheckSetupUseCase.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.mock(XctConfigSource, {
              find: () =>
                Effect.map(Effect.orDie(decodeXctConfig(config, FILE)), decoded => ({
                  file: FILE,
                  directory: '/work',
                  config: decoded,
                })),
            }),
            Layer.mock(XcodeToolchain, { inspect: xcode }),
            Layer.mock(PairedDevices, { list: paired }),
            Layer.mock(SchemeCatalog, { list: directory => schemes(directory) }),
            Layer.mock(SimulatorPool, {
              find: device =>
                device.model === 'iPhone 18 Pro'
                  ? Effect.succeed({ name: 'Team iPhone', runtime: 'iOS 27.3', exists: false })
                  : Effect.fail(
                      new SimulatorModelMissing({
                        platform: device.platform,
                        os: null,
                        model: device.model,
                        models: ['iPhone 18 Pro'],
                      }),
                    ),
            }),
            FileSystem.layerNoop({ exists: file => Effect.succeed(existing.includes(file)) }),
            Path.layer,
          ),
        ),
      ),
    ),
  )
const tagsOf = (checks: ReadonlyArray<{ level: string; finding: { _tag: string } }>) =>
  checks.map(({ level, finding }) => `${level} ${finding._tag}`)

describe(CheckSetupUseCase, () => {
  it.effect(
    'checks the configuration, Xcode, each device by its name and each run, and warns of a device no run tests on',
    () =>
      Effect.gen(function* () {
        const { file, checks } = yield* checkSetup({
          config: {
            macs: { mac: {} },
            simulators: {
              iphone: { platform: 'iOS', model: 'iPhone 18 Pro', simulator: 'Team iPhone' },
              ghost: { platform: 'iOS', model: 'iPhone 1' },
            },
            runs: [
              { name: 'ui', project: 'App.xcodeproj', scheme: 'App', devices: ['iphone', 'mac'] },
            ],
          },
        })

        expect([file, checks.map(({ level, finding }) => [level, finding])]).toStrictEqual([
          FILE,
          [
            ['ok', { _tag: 'ConfigValid' }],
            ['ok', { _tag: 'XcodeFound', version: 'Xcode 27.3' }],
            ['warning', { _tag: 'DeviceUnused', device: 'ghost' }],
            [
              'failure',
              {
                _tag: 'SimulatorMissing',
                device: 'ghost',
                error: new SimulatorModelMissing({
                  platform: 'iOS',
                  os: null,
                  model: 'iPhone 1',
                  models: ['iPhone 18 Pro'],
                }),
              },
            ],
            [
              'ok',
              {
                _tag: 'SimulatorFound',
                device: 'iphone',
                simulator: 'Team iPhone',
                runtime: 'iOS 27.3',
                exists: false,
              },
            ],
            ['ok', { _tag: 'MacFound', device: 'mac' }],
            ['ok', { _tag: 'RunLocated', run: 'ui', scheme: 'App', devices: ['iphone', 'mac'] }],
          ],
        ])
      }),
  )

  it.effect(
    'finds a physical device paired and reachable, paired but out of reach, not paired, or of another platform',
    () =>
      Effect.gen(function* () {
        const { checks } = yield* checkSetup({
          config: {
            physicalDevices: {
              a: { platform: 'iOS', udid: 'PHONE' },
              b: { platform: 'tvOS', udid: 'TV' },
              c: { platform: 'iOS', udid: 'NOWHERE' },
              d: { platform: 'iOS', udid: 'WATCH' },
            },
            runs: [
              {
                name: 'ui',
                project: 'App.xcodeproj',
                scheme: 'App',
                devices: ['a', 'b', 'c', 'd'],
              },
            ],
          },
        })

        expect(tagsOf(checks).slice(2, 6)).toStrictEqual([
          'ok PhysicalFound',
          'warning PhysicalUnreachable',
          'failure PhysicalNotPaired',
          'failure PhysicalOtherPlatform',
        ])
      }),
  )

  it.effect(
    'fails a run whose project is missing, whose scheme its project lacks, or whose scheme cannot be found',
    () =>
      Effect.gen(function* () {
        const { checks } = yield* checkSetup({
          config: {
            macs: { mac: {} },
            runs: [
              { name: 'gone', project: 'Gone.xcodeproj', scheme: 'App', devices: ['mac'] },
              { name: 'nope', project: 'App.xcodeproj', scheme: 'Nope', devices: ['mac'] },
              { name: 'unnamed', devices: ['mac'] },
            ],
          },
          schemes: directory =>
            directory === '/work'
              ? Effect.succeed(['App'])
              : Effect.fail(new SchemesUnreadable({ directory, reason: 'no project' })),
        })

        expect(checks.slice(3).map(({ level, finding }) => [level, finding])).toStrictEqual([
          ['failure', { _tag: 'RunPathMissing', run: 'gone', path: '/work/Gone.xcodeproj' }],
          ['failure', { _tag: 'RunSchemeMissing', run: 'nope', scheme: 'Nope', schemes: ['App'] }],
          ['ok', { _tag: 'RunLocated', run: 'unnamed', scheme: 'App', devices: ['mac'] }],
        ])
      }),
  )

  it.effect(
    'fails an Xcode older than 26 or none, and warns of one whose result bundles give no source locations',
    () =>
      Effect.gen(function* () {
        const config = {
          macs: { mac: {} },
          runs: [{ name: 'unit', scheme: 'App', devices: ['mac'] }],
        }
        const xcodes = yield* Effect.forEach(
          [
            Effect.succeed({ version: 'Xcode 25.4', major: 25, givesSourceLocations: true }),
            Effect.succeed({ ...XCODE, givesSourceLocations: false }),
            Effect.fail(new XcodeUnavailable({ reason: 'xcode-select: no developer tools' })),
          ],
          xcode => Effect.map(checkSetup({ config, xcode }), ({ checks }) => tagsOf(checks)[1]),
          { concurrency: 1 },
        )

        expect(xcodes).toStrictEqual([
          'failure XcodeTooOld',
          'warning XcodeWithoutSourceLocations',
          'failure XcodeMissing',
        ])
      }),
  )

  it.effect('fails a physical device when the paired devices cannot be listed', () =>
    Effect.gen(function* () {
      const { checks } = yield* checkSetup({
        config: {
          physicalDevices: { a: { platform: 'iOS', udid: 'PHONE' } },
          runs: [{ name: 'ui', project: 'App.xcodeproj', scheme: 'App', devices: ['a'] }],
        },
        paired: Effect.fail(new PairedDevicesUnreadable({ reason: 'devicectl crashed' })),
      })

      expect(tagsOf(checks)[2]).toBe('failure PairedDevicesMissing')
    }),
  )

  it.effect('reports an invalid configuration as its one check', () =>
    Effect.gen(function* () {
      const refused = new XctConfigInvalid({ file: FILE, problems: ['runs: is missing'] })
      const result = yield* CheckSetupUseCase.use(useCase => useCase.execute('/work')).pipe(
        Effect.provide(
          CheckSetupUseCase.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.mock(XctConfigSource, { find: () => Effect.fail(refused) }),
                Layer.mock(XcodeToolchain, {}),
                Layer.mock(PairedDevices, {}),
                Layer.mock(SchemeCatalog, {}),
                Layer.mock(SimulatorPool, {}),
                FileSystem.layerNoop({}),
                Path.layer,
              ),
            ),
          ),
        ),
      )

      expect(result).toStrictEqual({
        file: FILE,
        checks: [{ level: 'failure', finding: { _tag: 'ConfigRefused', error: refused } }],
      })
    }),
  )
})
