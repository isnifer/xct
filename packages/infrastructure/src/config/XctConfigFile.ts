import decodeXctConfig from '@xct/application/config/decodeXctConfig'
import XctConfigExists from '@xct/application/errors/XctConfigExists'
import XctConfigNotFound from '@xct/application/errors/XctConfigNotFound'
import XctConfigUnreadable from '@xct/application/errors/XctConfigUnreadable'
import XctConfigSource from '@xct/application/ports/XctConfigSource'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import renderConfigSource from './renderConfigSource'

const FILE_NAME = 'xct.config.ts'

/** `xct.config.ts` run by bun, the way vitest runs `vitest.config.ts`: its default export is the configuration. */
const XctConfigFile = Layer.effect(
  XctConfigSource,
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const load = Effect.fn('XctConfigFile.load')(function* (file: string) {
      const module: { readonly default?: unknown } = yield* Effect.tryPromise({
        try: () => import(file),
        catch: cause => new XctConfigUnreadable({ file, reason: String(cause) }),
      })
      return 'default' in module
        ? yield* decodeXctConfig(module.default, file)
        : yield* new XctConfigUnreadable({
            file,
            reason: 'exports no configuration: write export default defineConfig({ … })',
          })
    })

    const findFrom = Effect.fn('XctConfigFile.findFrom')(function* (
      directory: string,
      start: string,
    ): Effect.fn.Return<{ readonly directory: string; readonly file: string }, XctConfigNotFound> {
      const file = path.join(directory, FILE_NAME)
      if (yield* fileSystem.exists(file).pipe(Effect.orDie)) {
        return { directory, file }
      }
      const parent = path.dirname(directory)
      return parent === directory
        ? yield* new XctConfigNotFound({ start })
        : yield* findFrom(parent, start)
    })

    return XctConfigSource.of({
      create: Effect.fn('XctConfigFile.create')(function* (directory: string) {
        const file = path.join(directory, FILE_NAME)
        if (yield* fileSystem.exists(file).pipe(Effect.orDie)) {
          return yield* new XctConfigExists({ file })
        }
        return {
          file,
          write: config =>
            fileSystem.writeFileString(file, renderConfigSource(config)).pipe(Effect.orDie),
        }
      }),
      find: Effect.fn('XctConfigFile.find')(function* (start: string) {
        const { directory, file } = yield* findFrom(path.resolve(start), start)
        return { file, directory, config: yield* load(file) }
      }),
    })
  }),
)

export default XctConfigFile
