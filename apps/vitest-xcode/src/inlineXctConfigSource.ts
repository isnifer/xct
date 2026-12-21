import decodeXctConfig from '@xct/application/config/decodeXctConfig'
import type XctConfig from '@xct/application/config/XctConfig'
import XctConfigExists from '@xct/application/errors/XctConfigExists'
import XctConfigSource from '@xct/application/ports/XctConfigSource'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'

/** Supplies an inline `xct` configuration from `vitest.config.ts` without reading `xct.config.ts` from disk. */
export default function inlineXctConfigSource(
  raw: typeof XctConfig.Encoded,
): Layer.Layer<XctConfigSource, never, Path.Path> {
  return Layer.effect(
    XctConfigSource,
    Effect.gen(function* () {
      const path = yield* Path.Path
      return XctConfigSource.of({
        find: Effect.fn('InlineXctConfigSource.find')(function* (start: string) {
          const directory = path.resolve(start)
          const file = path.join(directory, 'vitest.config.ts')
          return { file, directory, config: yield* decodeXctConfig(raw, file) }
        }),
        create: directory =>
          Effect.fail(new XctConfigExists({ file: path.join(directory, 'vitest.config.ts') })),
      })
    }),
  )
}
