import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import * as Schema from 'effect/Schema'
import DevicePlatform from '#application/config/DevicePlatform'
import nameForConfig from '#application/config/nameForConfig'
import NoSchemeToTest from '#application/errors/NoSchemeToTest'
import NoXcodeContainer from '#application/errors/NoXcodeContainer'
import type SchemesUnreadable from '#application/errors/SchemesUnreadable'
import type XctConfigExists from '#application/errors/XctConfigExists'
import SchemeCatalog from '#application/ports/SchemeCatalog'
import SetupQuestions from '#application/ports/SetupQuestions'
import SimulatorPool from '#application/ports/SimulatorPool'
import XctConfigSource from '#application/ports/XctConfigSource'

const isPlatform = Schema.is(DevicePlatform)
const PACKAGE_SCHEME = '-Package'

/**
 * Writes a new `xct.config.ts` in `directory`, as `xct init`, from the answers to its questions: which projects,
 * workspaces and packages to test, found there and two levels below; which of their schemes, unless one is the only one
 * or the scheme of a package that tests every target; on this Mac and which simulators, of which OS and models; and on
 * which devices each run tests. Refused before any question when the directory has a configuration.
 */
export default class CreateConfigUseCase extends Context.Service<
  CreateConfigUseCase,
  {
    readonly execute: (
      directory: string,
    ) => Effect.Effect<
      string,
      XctConfigExists | NoXcodeContainer | SchemesUnreadable | NoSchemeToTest
    >
  }
>()('@xct/application/usecases/CreateConfigUseCase') {
  static readonly layer = Layer.effect(
    CreateConfigUseCase,
    Effect.gen(function* () {
      const configSource = yield* XctConfigSource
      const schemeCatalog = yield* SchemeCatalog
      const simulators = yield* SimulatorPool
      const questions = yield* SetupQuestions
      const path = yield* Path.Path

      return CreateConfigUseCase.of({
        execute: Effect.fn('CreateConfigUseCase.execute')(function* (directory: string) {
          const { file, write } = yield* configSource.create(directory)
          const containers = yield* schemeCatalog.containers(directory)
          if (containers.length === 0) {
            return yield* new NoXcodeContainer({ directory })
          }
          const chosen = (yield* questions.pickMany(
            'Test which?',
            containers.map(
              ({ kind, path: where }) => `${where === '.' ? 'this directory' : where} (${kind})`,
            ),
            'all',
          )).map(index => containers[index])

          const runs: Array<{
            readonly name: string
            readonly container: (typeof containers)[number]
            readonly scheme: string
          }> = []
          for (const container of chosen) {
            const opened = path.resolve(directory, container.path)
            const schemes = yield* schemeCatalog.list(
              container.kind === 'package' ? opened : directory,
              container.kind === 'package'
                ? null
                : { _tag: container.kind === 'project' ? 'Project' : 'Workspace', path: opened },
            )
            const packageScheme =
              container.kind === 'package'
                ? schemes.find(scheme => scheme.endsWith(PACKAGE_SCHEME))
                : undefined
            if (schemes.length === 0) {
              return yield* new NoSchemeToTest({ path: container.path })
            }
            const tested =
              schemes.length === 1
                ? schemes
                : packageScheme === undefined
                  ? (yield* questions.pickMany(
                      `Which schemes of ${container.path}?`,
                      schemes,
                      'all',
                    )).map(index => schemes[index])
                  : [packageScheme]
            for (const scheme of tested) {
              runs.push({
                name: nameForConfig(
                  scheme.endsWith(PACKAGE_SCHEME)
                    ? scheme.slice(0, -PACKAGE_SCHEME.length)
                    : scheme,
                  runs.map(run => run.name),
                ),
                container,
                scheme,
              })
            }
          }

          const runtimes = yield* simulators.runtimes
          const platforms = DevicePlatform.literals.filter(platform =>
            runtimes.some(runtime => runtime.platform === platform),
          )
          const targets = ['mac' as const, ...platforms]
          const picked = (yield* questions.pickMany(
            'Test on?',
            ['this Mac', ...platforms.map(platform => `${platform} simulator`)],
            'none',
          )).map(index => targets[index])
          const devices: Array<{
            readonly name: string
            readonly simulator: {
              readonly platform: typeof DevicePlatform.Type
              readonly model: string
              readonly os: string
            } | null
          }> = picked.includes('mac') ? [{ name: 'mac', simulator: null }] : []
          for (const platform of picked.filter(isPlatform)) {
            const versions = runtimes
              .filter(runtime => runtime.platform === platform)
              .toSorted((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
            const runtime =
              versions.length === 1
                ? versions[0]
                : versions[
                    yield* questions.pickOne(
                      `Which ${platform} version?`,
                      versions.map(({ version }) => version),
                    )
                  ]
            const models = (yield* questions.pickMany(
              `Which ${platform} models?`,
              runtime.models,
              'none',
            )).map(index => runtime.models[index])
            for (const model of models) {
              devices.push({
                name: nameForConfig(model, ['mac', ...devices.map(device => device.name)]),
                simulator: { platform, model, os: runtime.version },
              })
            }
          }
          const names = devices.map(device => device.name)
          const runDevices = yield* Effect.forEach(
            runs,
            run =>
              names.length === 1
                ? Effect.succeed(names)
                : Effect.map(
                    questions.pickMany(`Devices for the run ${run.name}?`, names, 'all'),
                    indexes => indexes.map(index => names[index]),
                  ),
            { concurrency: 1 },
          )
          const simulated = devices.flatMap(({ name, simulator }) =>
            simulator === null ? [] : [[name, simulator] as const],
          )

          yield* write({
            ...(picked.includes('mac') ? { macs: { mac: {} } } : {}),
            ...(simulated.length > 0 ? { simulators: Object.fromEntries(simulated) } : {}),
            runs: runs.map(({ name, container, scheme }, index) => ({
              name,
              ...(container.kind === 'package' && container.path === '.'
                ? {}
                : { [container.kind]: container.path }),
              scheme,
              devices: runDevices[index],
            })),
          })
          return file
        }),
      })
    }),
  )
}
