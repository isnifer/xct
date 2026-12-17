import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import startXcodebuild from './startXcodebuild'

const isOff = Bun.env.XCT_INTEGRATION === undefined

layer(BunServices.layer)('starting xcodebuild', it => {
  it.effect.skipIf(isOff)('gives the exit status once the log holds all xcodebuild printed', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const directory = yield* fileSystem.makeTempDirectoryScoped()
      const log = `${directory}/xcodebuild.log`

      const xcodebuild = yield* startXcodebuild({
        arguments: ['-version'],
        directory,
        log,
        testEnvironment: {},
      })

      const exitStatus = yield* xcodebuild.exitStatus

      expect([
        exitStatus,
        (yield* fileSystem.readFileString(log)).startsWith('Xcode '),
      ]).toStrictEqual([{ _tag: 'Exited', code: 0 }, true])
    }),
  )

  it.effect.skipIf(isOff)(
    'gives the exit status of a failed xcodebuild, with its error in the log',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const directory = yield* fileSystem.makeTempDirectoryScoped()
        const log = `${directory}/xcodebuild.log`

        const xcodebuild = yield* startXcodebuild({
          arguments: ['-list', '-resultBundlePath', `${directory}/result.xcresult`],
          directory,
          log,
          testEnvironment: {},
        })

        const exitStatus = yield* xcodebuild.exitStatus

        expect(exitStatus).toStrictEqual({ _tag: 'Exited', code: 66 })
        expect(yield* fileSystem.readFileString(log)).toContain(
          'does not contain an Xcode project, workspace or package.',
        )
      }),
  )
})
