import XcodeUnavailable from '@xct/application/errors/XcodeUnavailable'
import XcodeToolchain from '@xct/application/ports/XcodeToolchain'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Schema from 'effect/Schema'
import * as SemVer from 'effect/SemVer'
import captureCommand from '#infrastructure/process/captureCommand'
import sourceLocationsSince from '#infrastructure/xcresult/sourceLocationsSince'
import XcresultSchemaVersion from '#infrastructure/xcresult/XcresultSchemaVersion'

const decodeSchemaVersion = Schema.decodeEffect(XcresultSchemaVersion)

/** The Xcode `xcode-select` chose, as `xcodebuild -version` and the help of `xcresulttool` describe it. */
const XcodebuildToolchain = Layer.effect(
  XcodeToolchain,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner
    const capture = (command: string, args: ReadonlyArray<string>) =>
      captureCommand(ChildProcess.make(command, args)).pipe(
        Effect.provideService(ChildProcessSpawner, spawner),
        Effect.mapError(error => new XcodeUnavailable({ reason: error.message })),
        Effect.flatMap(({ stdout, stderr, exitCode }) =>
          exitCode === 0
            ? Effect.succeed(stdout)
            : Effect.fail(
                new XcodeUnavailable({
                  reason: stderr.trim() || `${command} ${args.join(' ')} exited with ${exitCode}`,
                }),
              ),
        ),
      )

    return XcodeToolchain.of({
      inspect: Effect.gen(function* () {
        const version = (yield* capture('xcodebuild', ['-version'])).split('\n')[0] ?? ''
        const major = /^Xcode (\d+)/.exec(version)?.[1]
        if (major === undefined) {
          return yield* new XcodeUnavailable({
            reason: `xcodebuild -version names no Xcode: ${version}`,
          })
        }
        const schema = yield* decodeSchemaVersion(
          yield* capture('xcrun', ['xcresulttool', 'help', 'get', 'test-results', 'tests']),
        ).pipe(Effect.mapError(error => new XcodeUnavailable({ reason: error.message })))
        return {
          version,
          major: Number(major),
          givesSourceLocations: SemVer.isGreaterThanOrEqualTo(schema, sourceLocationsSince),
        }
      }),
    })
  }),
)

export default XcodebuildToolchain
