import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Effect from 'effect/Effect'
import * as Path from 'effect/Path'
import type TestRun from '#application/config/TestRun'
import NoScheme from '#application/errors/NoScheme'
import SeveralSchemes from '#application/errors/SeveralSchemes'
import SchemeCatalog from '#application/ports/SchemeCatalog'

/**
 * What xcodebuild opens for a run, found from the configuration's `directory`: the directory it works in, its Swift
 * package's or the configuration's; its project or workspace; and its scheme, the one it names, else the only scheme
 * there, else the only `-Package` scheme of a package.
 */
const locateRun = Effect.fn('locateRun')(function* (run: typeof TestRun.Type, directory: string) {
  const path = yield* Path.Path
  const schemeCatalog = yield* SchemeCatalog
  const runDirectory = run.package === undefined ? directory : path.resolve(directory, run.package)
  const container: XcodeContainer | null =
    run.project === undefined
      ? run.workspace === undefined
        ? null
        : { _tag: 'Workspace', path: path.resolve(directory, run.workspace) }
      : { _tag: 'Project', path: path.resolve(directory, run.project) }
  const schemes = run.scheme === undefined ? yield* schemeCatalog.list(runDirectory, container) : []
  const packageSchemes = schemes.filter(scheme => scheme.endsWith('-Package'))
  const scheme =
    run.scheme
    ?? (schemes.length === 1
      ? schemes[0]
      : packageSchemes.length === 1
        ? packageSchemes[0]
        : undefined)

  return scheme === undefined
    ? yield* schemes.length === 0
        ? new NoScheme({ run: run.name, directory: runDirectory })
        : new SeveralSchemes({ run: run.name, schemes })
    : { scheme, directory: runDirectory, container }
})

export default locateRun
