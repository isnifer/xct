import DevicePlatform from '@xct/application/config/DevicePlatform'
import type Simulator from '@xct/application/config/Simulator'
import SimulatorPool from '@xct/application/ports/SimulatorPool'
import Destination from '@xct/domain/value-objects/Destination'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Schema from 'effect/Schema'
import ProcessLocks from '#infrastructure/locks/ProcessLocks'
import captureCommand from '#infrastructure/process/captureCommand'
import chooseSimulator from '#infrastructure/simulators/chooseSimulator'
import loadSimulatorCatalog from '#infrastructure/simulators/loadSimulatorCatalog'

/** The files iOS keeps its effective restrictions in, inside a simulator's data; they exist after its first boot. */
const RESTRICTION_FILES = [
  'Containers/Shared/SystemGroup/systemgroup.com.apple.configurationprofiles/Library/ConfigurationProfiles/UserSettings.plist',
  'Library/UserConfigurationProfiles/EffectiveUserSettings.plist',
  'Library/UserConfigurationProfiles/PublicInfo/PublicEffectiveUserSettings.plist',
]
const STATUS_BAR_FLAGS = [
  'time',
  'dataNetwork',
  'wifiMode',
  'wifiBars',
  'cellularMode',
  'cellularBars',
  'operatorName',
  'batteryState',
  'batteryLevel',
] as const
/**
 * Right after the first boot of some simulators (iPhone 18 Pro on iOS 27.3, checked with Xcode 27.3), the accessibility
 * daemon resets its preferences once, a few seconds after `bootstatus`, and drops Reduce Motion written before. A
 * simulator booted now keeps it only once it held for these checks in a row; one booted earlier keeps it at once.
 */
const REDUCE_MOTION_CHECKS_AFTER_BOOT = 5
const REDUCE_MOTION_CHECK_INTERVAL = Duration.seconds(1)
const REDUCE_MOTION_MOST_CHECKS = 30
/**
 * iOS keeps a snapshot of the wallpaper for every boot, rotation and appearance under `scratch` in this store and never
 * drops them: a simulator xct boots run after run piles up gigabytes. With them gone the wallpaper draws afresh.
 */
const POSTER_STORE = 'Library/Application Support/PRBPosterExtensionDataStore'
const isPlatform = Schema.is(DevicePlatform)
/** Simulators found or created with `simctl`, locked against other xct processes, set up as their device says. */
const SimctlSimulatorPool = Layer.effect(
  SimulatorPool,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner
    const locks = yield* ProcessLocks
    const run = (command: string, args: ReadonlyArray<string>) =>
      captureCommand(ChildProcess.make(command, args)).pipe(
        Effect.provideService(ChildProcessSpawner, spawner),
        Effect.orDie,
        Effect.flatMap(({ stdout, stderr, exitCode }) =>
          exitCode === 0
            ? Effect.succeed(stdout)
            : Effect.die(`${command} ${args.join(' ')} exited with ${exitCode}: ${stderr.trim()}`),
        ),
      )
    const simctl = (...args: ReadonlyArray<string>) => run('xcrun', ['simctl', ...args])
    const loadCatalog = Effect.provideService(loadSimulatorCatalog, ChildProcessSpawner, spawner)

    const applySettings = Effect.fn('SimctlSimulatorPool.applySettings')(function* (
      udid: string,
      booted: boolean,
      settings: NonNullable<(typeof Simulator.Type)['settings']>,
    ) {
      const {
        hardwareKeyboard,
        passwordAutoFill,
        statusBar,
        appearance,
        increaseContrast,
        contentSize,
        reduceMotion,
        logging,
      } = settings
      if (hardwareKeyboard !== undefined) {
        yield* run('/usr/bin/defaults', [
          'write',
          'com.apple.iphonesimulator',
          'DevicePreferences',
          '-dict-add',
          udid,
          `{ ConnectHardwareKeyboard = ${hardwareKeyboard ? 1 : 0}; }`,
        ])
      }
      if (passwordAutoFill !== undefined) {
        const catalog = yield* loadCatalog
        const dataPath = Object.values(catalog.devices)
          .flat()
          .find(device => device.udid === udid)?.dataPath
        const files = RESTRICTION_FILES.map(file => `${dataPath}/${file}`)
        const existing = yield* Effect.forEach(
          files,
          file => run('/bin/test', ['-e', file]).pipe(Effect.exit),
          {
            concurrency: 'unbounded',
          },
        )
        if (!booted && existing.some(exit => exit._tag === 'Failure')) {
          yield* simctl('bootstatus', udid, '-b')
          yield* simctl('shutdown', udid)
        }
        yield* Effect.forEach(
          files,
          file =>
            run('/usr/bin/plutil', [
              '-replace',
              'restrictedBool.allowPasswordAutoFill.value',
              '-bool',
              passwordAutoFill ? 'YES' : 'NO',
              file,
            ]),
          { concurrency: 1 },
        )
      }
      const ui = [
        ...(appearance === undefined ? [] : [['appearance', appearance]]),
        ...(increaseContrast === undefined
          ? []
          : [['increase_contrast', increaseContrast ? 'enabled' : 'disabled']]),
        ...(contentSize === undefined ? [] : [['content_size', contentSize]]),
      ]
      if (
        statusBar !== undefined
        || ui.length > 0
        || reduceMotion !== undefined
        || logging !== undefined
      ) {
        yield* simctl('bootstatus', udid, '-b')
      }
      if (reduceMotion !== undefined) {
        const writeReduceMotion = simctl(
          'spawn',
          udid,
          'defaults',
          'write',
          'com.apple.Accessibility',
          'ReduceMotionEnabled',
          '-bool',
          reduceMotion ? 'YES' : 'NO',
        )
        const checksToHold = booted ? 1 : REDUCE_MOTION_CHECKS_AFTER_BOOT
        yield* writeReduceMotion
        let held = 0
        for (let check = 1; held < checksToHold; check += 1) {
          if (check > REDUCE_MOTION_MOST_CHECKS) {
            return yield* Effect.die(
              `Reduce Motion of the simulator ${udid} does not stay ${reduceMotion ? 'on' : 'off'}`,
            )
          }
          if (checksToHold > 1) {
            yield* Effect.sleep(REDUCE_MOTION_CHECK_INTERVAL)
          }
          const value = yield* simctl(
            'spawn',
            udid,
            'defaults',
            'read',
            'com.apple.Accessibility',
            'ReduceMotionEnabled',
          )
          if (value.trim() === (reduceMotion ? '1' : '0')) {
            held += 1
          } else {
            held = 0
            yield* writeReduceMotion
          }
        }
      }
      if (logging !== undefined) {
        yield* Effect.forEach(
          Object.entries(logging),
          ([subsystem, level]) =>
            simctl(
              'spawn',
              udid,
              'log',
              'config',
              '--subsystem',
              subsystem,
              '--mode',
              `level:${level}`,
            ),
          { concurrency: 1 },
        )
      }
      if (statusBar !== undefined) {
        yield* simctl(
          'status_bar',
          udid,
          'override',
          ...STATUS_BAR_FLAGS.flatMap(flag =>
            statusBar[flag] === undefined ? [] : [`--${flag}`, String(statusBar[flag])],
          ),
        )
      }
      yield* Effect.forEach(ui, option => simctl('ui', udid, ...option), { concurrency: 1 })
    })

    const take = Effect.fn('SimctlSimulatorPool.take')(function* (
      device: { readonly name: string } & typeof Simulator.Type,
      udid: string,
      name: string,
      runtimeName: string,
      copy: number,
      booted: boolean,
    ) {
      yield* locks.markTaken(udid)
      yield* Effect.addFinalizer(() =>
        simctl('shutdown', udid).pipe(Effect.ignore, Effect.andThen(locks.unmarkTaken(udid))),
      )
      yield* applySettings(udid, booted, device.settings ?? {})
      return {
        udid,
        name,
        destination: Destination.make({
          argument: `id=${udid}`,
          label: `${name} · ${runtimeName}`,
        }),
        copyOf: copy === 1 ? null : (device.simulator ?? device.model),
      }
    })

    return SimulatorPool.of({
      runtimes: Effect.map(loadCatalog, catalog =>
        catalog.runtimes.flatMap(runtime =>
          runtime.isAvailable && isPlatform(runtime.platform)
            ? [
                {
                  platform: runtime.platform,
                  version: runtime.version,
                  models: runtime.supportedDeviceTypes.map(({ name }) => name),
                },
              ]
            : [],
        ),
      ),
      find: Effect.fn('SimctlSimulatorPool.find')(function* (device: typeof Simulator.Type) {
        const choice = yield* chooseSimulator(yield* loadCatalog, device, 1)
        return {
          name: choice.name,
          runtime: choice.runtimeName,
          exists: choice._tag === 'Existing',
        }
      }),
      reserve: Effect.fn('SimctlSimulatorPool.reserve')(function* (
        device: { readonly name: string } & typeof Simulator.Type,
        taken: ReadonlyArray<string>,
      ) {
        for (let copy = 1; ; copy += 1) {
          const catalog = yield* loadCatalog
          const choice = yield* chooseSimulator(catalog, device, copy)
          if (choice._tag === 'Existing') {
            const ours = yield* locks.holds(`simulator ${choice.udid}`)
            const leftBehind = choice.booted && !ours && (yield* locks.isLeftBehind(choice.udid))
            const free =
              !taken.includes(choice.udid)
              && (ours
                || ((!choice.booted || leftBehind)
                  && (yield* locks.acquire(`simulator ${choice.udid}`))))
            if (free) {
              if (leftBehind) {
                yield* simctl('shutdown', choice.udid)
              }
              const dataPath = Object.values(catalog.devices)
                .flat()
                .find(found => found.udid === choice.udid)?.dataPath
              const posterStore = `${dataPath}/${POSTER_STORE}`
              const shutDown = !choice.booted || leftBehind
              if (
                shutDown
                && (yield* run('/bin/test', ['-d', posterStore]).pipe(Effect.exit))._tag
                  === 'Success'
              ) {
                yield* run('/usr/bin/find', [
                  posterStore,
                  '-type',
                  'd',
                  '-name',
                  'SnapshotCache.cachedb',
                  '-path',
                  '*/scratch/*',
                  '-prune',
                  '-exec',
                  'rm',
                  '-rf',
                  '{}',
                  '+',
                ])
              }
              return yield* take(
                device,
                choice.udid,
                choice.name,
                choice.runtimeName,
                copy,
                choice.booted && !leftBehind,
              )
            }
          }
          if (
            choice._tag === 'Create'
            && (yield* locks.acquire(`new simulator ${choice.runtime} ${choice.name}`))
          ) {
            const udid = (yield* simctl(
              'create',
              choice.name,
              choice.deviceType,
              choice.runtime,
            )).trim()
            yield* locks.acquire(`simulator ${udid}`)
            return yield* take(device, udid, choice.name, choice.runtimeName, copy, false)
          }
        }
      }),
    })
  }),
)

export default SimctlSimulatorPool
