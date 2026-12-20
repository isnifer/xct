import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import * as Result from 'effect/Result'
import locateRun from '#application/config/locateRun'
import resolveRunPaths from '#application/config/resolveRunPaths'
import type XctConfig from '#application/config/XctConfig'
import type XctConfigNotFound from '#application/errors/XctConfigNotFound'
import PairedDevices from '#application/ports/PairedDevices'
import SchemeCatalog from '#application/ports/SchemeCatalog'
import SimulatorPool from '#application/ports/SimulatorPool'
import XcodeToolchain from '#application/ports/XcodeToolchain'
import XctConfigSource from '#application/ports/XctConfigSource'
import type SetupCheck from '#application/responses/SetupCheck'

/** The oldest Xcode whose xcodebuild and xcresulttool xct reads. */
const MINIMUM_XCODE = 26

/**
 * Checks the nearest configuration and that this Mac has what it names, as `xct doctor`: that the configuration is
 * valid, the Xcode in use, each device in the order of its name, a device no run tests on, and where each run builds
 * and its scheme. Nothing is built, booted or created.
 */
export default class CheckSetupUseCase extends Context.Service<
  CheckSetupUseCase,
  {
    readonly execute: (
      start: string,
    ) => Effect.Effect<
      { readonly file: string; readonly checks: ReadonlyArray<SetupCheck> },
      XctConfigNotFound
    >
  }
>()('@xct/application/usecases/CheckSetupUseCase') {
  static readonly layer = Layer.effect(
    CheckSetupUseCase,
    Effect.gen(function* () {
      const configSource = yield* XctConfigSource
      const toolchain = yield* XcodeToolchain
      const simulators = yield* SimulatorPool
      const pairedDevices = yield* PairedDevices
      const schemeCatalog = yield* SchemeCatalog
      const fileSystem = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const services = yield* Effect.context<Path.Path | SchemeCatalog>()

      const checkXcode = toolchain.inspect.pipe(
        Effect.map(({ version, major, givesSourceLocations }): SetupCheck =>
          major < MINIMUM_XCODE
            ? {
                level: 'failure',
                finding: { _tag: 'XcodeTooOld', version, minimum: MINIMUM_XCODE },
              }
            : givesSourceLocations
              ? { level: 'ok', finding: { _tag: 'XcodeFound', version } }
              : { level: 'warning', finding: { _tag: 'XcodeWithoutSourceLocations', version } },
        ),
        Effect.catchTag('XcodeUnavailable', error =>
          Effect.succeed<SetupCheck>({
            level: 'failure',
            finding: { _tag: 'XcodeMissing', error },
          }),
        ),
      )

      const checkRun = Effect.fn('CheckSetupUseCase.checkRun')(function* (
        run: (typeof XctConfig.Type)['runs'][number],
        directory: string,
      ): Effect.fn.Return<SetupCheck> {
        const where = resolveRunPaths(run, directory, path)
        const opened = where.container?.path ?? where.directory
        const located = (scheme: string): SetupCheck => ({
          level: 'ok',
          finding: { _tag: 'RunLocated', run: run.name, scheme, devices: run.devices },
        })
        if (!(yield* fileSystem.exists(opened).pipe(Effect.orDie))) {
          return {
            level: 'failure',
            finding: { _tag: 'RunPathMissing', run: run.name, path: opened },
          }
        }
        if (run.scheme !== undefined) {
          const named = run.scheme
          const schemes = yield* Effect.result(schemeCatalog.list(where.directory, where.container))
          if (Result.isFailure(schemes)) {
            return {
              level: 'failure',
              finding: { _tag: 'RunNotLocated', run: run.name, error: schemes.failure },
            }
          }
          return schemes.success.includes(named)
            ? located(named)
            : {
                level: 'failure',
                finding: {
                  _tag: 'RunSchemeMissing',
                  run: run.name,
                  scheme: named,
                  schemes: schemes.success,
                },
              }
        }
        const found = yield* Effect.result(
          locateRun(run, directory).pipe(Effect.provideContext(services)),
        )
        return Result.isSuccess(found)
          ? located(found.success.scheme)
          : {
              level: 'failure',
              finding: { _tag: 'RunNotLocated', run: run.name, error: found.failure },
            }
      })

      return CheckSetupUseCase.of({
        execute: Effect.fn('CheckSetupUseCase.execute')(function* (start: string) {
          return yield* Effect.gen(function* () {
            const { file, directory, config } = yield* configSource.find(start)
            const tested = new Set(config.runs.flatMap(run => run.devices))
            const paired = yield* Effect.cached(Effect.result(pairedDevices.list))
            const devices = [
              ...Object.keys(config.macs ?? {}).map(name => ({ name, kind: 'mac' as const })),
              ...Object.entries(config.simulators ?? {}).map(([name, simulator]) => ({
                name,
                kind: 'simulator' as const,
                simulator,
              })),
              ...Object.entries(config.physicalDevices ?? {}).map(([name, device]) => ({
                name,
                kind: 'physical' as const,
                device,
              })),
            ].toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

            const deviceChecks = yield* Effect.forEach(
              devices,
              device =>
                Effect.gen(function* () {
                  const unused: ReadonlyArray<SetupCheck> = tested.has(device.name)
                    ? []
                    : [{ level: 'warning', finding: { _tag: 'DeviceUnused', device: device.name } }]
                  if (device.kind === 'mac') {
                    return [
                      ...unused,
                      { level: 'ok', finding: { _tag: 'MacFound', device: device.name } },
                    ] satisfies ReadonlyArray<SetupCheck>
                  }
                  if (device.kind === 'simulator') {
                    return [
                      ...unused,
                      yield* simulators.find(device.simulator).pipe(
                        Effect.map(({ name, runtime, exists }): SetupCheck => ({
                          level: 'ok',
                          finding: {
                            _tag: 'SimulatorFound',
                            device: device.name,
                            simulator: name,
                            runtime,
                            exists,
                          },
                        })),
                        Effect.catch(error =>
                          Effect.succeed<SetupCheck>({
                            level: 'failure',
                            finding: { _tag: 'SimulatorMissing', device: device.name, error },
                          }),
                        ),
                      ),
                    ]
                  }
                  const listed = yield* paired
                  if (Result.isFailure(listed)) {
                    return [
                      ...unused,
                      {
                        level: 'failure',
                        finding: {
                          _tag: 'PairedDevicesMissing',
                          device: device.name,
                          error: listed.failure,
                        },
                      },
                    ] satisfies ReadonlyArray<SetupCheck>
                  }
                  const entry = listed.success.find(each => each.udid === device.device.udid)
                  const check: SetupCheck =
                    entry === undefined
                      ? {
                          level: 'failure',
                          finding: {
                            _tag: 'PhysicalNotPaired',
                            device: device.name,
                            udid: device.device.udid,
                          },
                        }
                      : entry.platform !== device.device.platform
                        ? {
                            level: 'failure',
                            finding: {
                              _tag: 'PhysicalOtherPlatform',
                              device: device.name,
                              name: entry.name,
                              platform: entry.platform,
                              expected: device.device.platform,
                            },
                          }
                        : entry.connected
                          ? {
                              level: 'ok',
                              finding: {
                                _tag: 'PhysicalFound',
                                device: device.name,
                                name: entry.name,
                              },
                            }
                          : {
                              level: 'warning',
                              finding: {
                                _tag: 'PhysicalUnreachable',
                                device: device.name,
                                name: entry.name,
                              },
                            }
                  return [...unused, check]
                }),
              { concurrency: 1 },
            )
            const runChecks = yield* Effect.forEach(config.runs, run => checkRun(run, directory), {
              concurrency: 1,
            })

            return {
              file,
              checks: [
                { level: 'ok', finding: { _tag: 'ConfigValid' } },
                yield* checkXcode,
                ...deviceChecks.flat(),
                ...runChecks,
              ] satisfies ReadonlyArray<SetupCheck>,
            }
          }).pipe(
            Effect.catchTags({
              XctConfigInvalid: error =>
                Effect.succeed({
                  file: error.file,
                  checks: [
                    { level: 'failure', finding: { _tag: 'ConfigRefused', error } },
                  ] satisfies ReadonlyArray<SetupCheck>,
                }),
              XctConfigUnreadable: error =>
                Effect.succeed({
                  file: error.file,
                  checks: [
                    { level: 'failure', finding: { _tag: 'ConfigRefused', error } },
                  ] satisfies ReadonlyArray<SetupCheck>,
                }),
            }),
          )
        }),
      })
    }),
  )
}
