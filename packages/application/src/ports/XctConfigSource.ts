import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type XctConfig from '#application/config/XctConfig'
import type XctConfigInvalid from '#application/errors/XctConfigInvalid'
import type XctConfigNotFound from '#application/errors/XctConfigNotFound'
import type XctConfigUnreadable from '#application/errors/XctConfigUnreadable'

/**
 * The nearest `xct.config.ts` in `start` or a directory above it, checked: the file, its directory, which the paths of
 * its runs are relative to, and its configuration with every default filled in.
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
  }
>()('@xct/application/ports/XctConfigSource') {}
