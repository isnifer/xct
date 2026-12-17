import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type SchemesUnreadable from '#application/errors/SchemesUnreadable'

/** The schemes xcodebuild finds in a directory, or in the project or workspace it opens there. */
export default class SchemeCatalog extends Context.Service<
  SchemeCatalog,
  {
    readonly list: (
      directory: string,
      container: XcodeContainer | null,
    ) => Effect.Effect<ReadonlyArray<string>, SchemesUnreadable>
  }
>()('@xct/application/ports/SchemeCatalog') {}
