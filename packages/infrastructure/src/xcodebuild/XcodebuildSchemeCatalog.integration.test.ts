import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import SchemeCatalog from '@xct/application/ports/SchemeCatalog'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import XcodebuildSchemeCatalog from './XcodebuildSchemeCatalog'

const FIXTURES = `${import.meta.dirname}/../../../../Fixtures`
const isOff = Bun.env.XCT_INTEGRATION === undefined
const XCODEBUILD_LIST_TIMEOUT = 60_000

layer(XcodebuildSchemeCatalog.pipe(Layer.provideMerge(BunServices.layer)), {
  excludeTestServices: true,
})('XcodebuildSchemeCatalog', it => {
  it.effect.skipIf(isOff)(
    'lists the schemes of the Swift package in a directory',
    () =>
      Effect.gen(function* () {
        const catalog = yield* SchemeCatalog

        expect([
          yield* catalog.list(`${FIXTURES}/Sample`, null),
          yield* catalog.list(`${FIXTURES}/Snapshots`, null),
        ]).toStrictEqual([['Sample'], ['Snapshots-Package']])
      }),
    XCODEBUILD_LIST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'lists the schemes of the project or workspace a run names',
    () =>
      Effect.gen(function* () {
        const catalog = yield* SchemeCatalog

        expect([
          yield* catalog.list(FIXTURES, { _tag: 'Project', path: `${FIXTURES}/App/App.xcodeproj` }),
          yield* catalog.list(FIXTURES, {
            _tag: 'Workspace',
            path: `${FIXTURES}/App/App.xcodeproj/project.xcworkspace`,
          }),
        ]).toStrictEqual([['App'], ['App']])
      }),
    XCODEBUILD_LIST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'says what xcodebuild says when nothing is where a run tests',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const empty = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        const catalog = yield* SchemeCatalog

        const refusal = yield* Effect.flip(catalog.list(empty, null))

        expect(refusal.reason).toBe(
          `The directory ${empty} does not contain an Xcode project, workspace or package.`,
        )
      }),
    XCODEBUILD_LIST_TIMEOUT,
  )
})
