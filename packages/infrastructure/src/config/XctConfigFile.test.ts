import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import XctConfigSource from '@xct/application/ports/XctConfigSource'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import XctConfigFile from './XctConfigFile'

const DEFINE_CONFIG = `${import.meta.dirname}/../../../application/src/config/defineConfig.ts`
const ONE_RUN = `{ macs: { mac: {} }, runs: [{ name: 'unit', devices: ['mac'] }] }`

const writeFiles = (files: Record<string, string>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const root = yield* fileSystem.makeTempDirectoryScoped()
    yield* Effect.forEach(
      Object.entries(files),
      ([file, content]) =>
        Effect.andThen(
          fileSystem.makeDirectory(`${root}/${file.slice(0, file.lastIndexOf('/'))}`, {
            recursive: true,
          }),
          fileSystem.writeFileString(`${root}/${file}`, content),
        ),
      { concurrency: 'unbounded' },
    )
    return root
  })
const find = (start: string) =>
  Effect.gen(function* () {
    const source = yield* XctConfigSource
    return yield* source.find(start)
  })
layer(Layer.provideMerge(XctConfigFile, BunServices.layer))(
  'the configuration in xct.config.ts',
  it => {
    it.effect('is the nearest one above where xct starts, its defaults filled in', () =>
      Effect.gen(function* () {
        const root = yield* writeFiles({
          'xct.config.ts': `export default { macs: { mac: {} }, runs: [{ name: 'outer', devices: ['mac'] }] }`,
          'App/xct.config.ts': `import defineConfig from '${DEFINE_CONFIG}'\nexport default defineConfig(${ONE_RUN})`,
          'App/Sources/Feature/.keep': '',
        })

        expect(yield* find(`${root}/App/Sources/Feature`)).toStrictEqual({
          file: `${root}/App/xct.config.ts`,
          directory: `${root}/App`,
          config: {
            macs: { mac: {} },
            runs: [
              {
                name: 'unit',
                devices: ['mac'],
                xcodebuildArgs: [],
                testEnvironment: {},
                slowTestThreshold: 300,
                retry: 0,
                workers: 1,
                coverage: { enabled: false },
              },
            ],
          },
        })
      }),
    )

    it.effect('is missing when no directory up to the root has one', () =>
      Effect.gen(function* () {
        const root = yield* writeFiles({ 'App/.keep': '' })
        expect(yield* Effect.flip(find(`${root}/App`))).toMatchObject({
          _tag: 'XctConfigNotFound',
          start: `${root}/App`,
        })
      }),
    )

    it.effect('is unreadable when the file throws as it runs', () =>
      Effect.gen(function* () {
        const root = yield* writeFiles({ 'xct.config.ts': `throw new Error('no config today')` })
        expect(yield* Effect.flip(find(root))).toMatchObject({
          _tag: 'XctConfigUnreadable',
          file: `${root}/xct.config.ts`,
          reason: 'Error: no config today',
        })
      }),
    )

    it.effect('is unreadable when the file exports no configuration', () =>
      Effect.gen(function* () {
        const root = yield* writeFiles({ 'xct.config.ts': `export const config = ${ONE_RUN}` })

        expect(yield* Effect.flip(find(root))).toMatchObject({
          _tag: 'XctConfigUnreadable',
          file: `${root}/xct.config.ts`,
          reason: 'exports no configuration: write export default defineConfig({ … })',
        })
      }),
    )

    it.effect('is invalid with every problem of the file it is in', () =>
      Effect.gen(function* () {
        const root = yield* writeFiles({ 'xct.config.ts': `export default { runs: [] }` })

        expect(yield* Effect.flip(find(root))).toMatchObject({
          _tag: 'XctConfigInvalid',
          file: `${root}/xct.config.ts`,
          problems: ['runs needs at least one run, e.g. { name: "tests", devices: ["mac"] }'],
        })
      }),
    )
  },
)
