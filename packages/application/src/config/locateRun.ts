import * as Effect from 'effect/Effect'
import * as Path from 'effect/Path'
import resolveRunPaths from '#application/config/resolveRunPaths'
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
  const schemeCatalog = yield* SchemeCatalog
  const { directory: runDirectory, container } = resolveRunPaths(run, directory, yield* Path.Path)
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
