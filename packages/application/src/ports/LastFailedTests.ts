import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type ArtifactNotWritten from '#application/errors/ArtifactNotWritten'

/** The tests that failed in the last runs of a run on a device, by their `Target/Suite/test()`, for `--last-failed`. */
export default class LastFailedTests extends Context.Service<
  LastFailedTests,
  {
    /** `folder` is the run's folder among the project's artifacts: `unit-mac`; none saved yet means none failed. */
    readonly read: (root: string, folder: string) => Effect.Effect<ReadonlyArray<string>>
    readonly write: (
      root: string,
      folder: string,
      tests: ReadonlyArray<string>,
    ) => Effect.Effect<void, ArtifactNotWritten>
  }
>()('@xct/application/ports/LastFailedTests') {}
