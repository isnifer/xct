import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import type * as Path from 'effect/Path'
import type TestRun from '#application/config/TestRun'

/**
 * Where xcodebuild works for a run and what it opens, from the configuration's `directory`: the run's Swift package or
 * the configuration's directory, and its project or workspace, null for a package.
 */
export default function resolveRunPaths(
  run: typeof TestRun.Type,
  directory: string,
  path: Path.Path,
): { readonly directory: string; readonly container: XcodeContainer | null } {
  return {
    directory: run.package === undefined ? directory : path.resolve(directory, run.package),
    container:
      run.project === undefined
        ? run.workspace === undefined
          ? null
          : { _tag: 'Workspace', path: path.resolve(directory, run.workspace) }
        : { _tag: 'Project', path: path.resolve(directory, run.project) },
  }
}
