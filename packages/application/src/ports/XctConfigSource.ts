import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type XctConfig from '#application/config/XctConfig'
import type XctConfigExists from '#application/errors/XctConfigExists'
import type XctConfigInvalid from '#application/errors/XctConfigInvalid'
import type XctConfigNotFound from '#application/errors/XctConfigNotFound'
import type XctConfigUnreadable from '#application/errors/XctConfigUnreadable'

/**
 * The nearest `xct.config.ts` in `start` or a directory above it, checked: the file, its directory, which the paths of
 * its runs are relative to, and its configuration with every default filled in. `create` takes the file of a new
 * configuration in `directory`, refused when it has one, and `write` writes it there with `defineConfig`.
 */
export default class XctConfigSource extends Context.Service<
  XctConfigSource,
  {
    readonly find: (
      start: string,
    ) => Effect.Effect<
      { readonly file: string; readonly directory: string; readonly config: typeof XctConfig.Type },
      XctConfigNotFound | XctConfigUnreadable | XctConfigInvalid
    >
    readonly create: (directory: string) => Effect.Effect<
      {
        readonly file: string
        readonly write: (config: typeof XctConfig.Encoded) => Effect.Effect<void>
      },
      XctConfigExists
    >
  }
>()('@xct/application/ports/XctConfigSource') {}
