import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type SchemesUnreadable from '#application/errors/SchemesUnreadable'

/**
 * The schemes xcodebuild finds in a directory, or in the project or workspace it opens there. `containers` finds the
 * projects, workspaces and Swift packages in a directory and the two levels below it, their paths relative to it, `.`
 * for the directory itself.
 */
export default class SchemeCatalog extends Context.Service<
  SchemeCatalog,
  {
    readonly list: (
      directory: string,
      container: XcodeContainer | null,
    ) => Effect.Effect<ReadonlyArray<string>, SchemesUnreadable>
    readonly containers: (directory: string) => Effect.Effect<
      ReadonlyArray<{
        readonly kind: 'package' | 'project' | 'workspace'
        readonly path: string
      }>
    >
  }
>()('@xct/application/ports/SchemeCatalog') {}
