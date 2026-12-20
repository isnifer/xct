import type LiveProgressLost from '@xct/domain/events/LiveProgressLost'
import type RunEnding from '@xct/domain/value-objects/RunEnding'
import type TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type * as Stream from 'effect/Stream'
import type RunnerRequest from '#application/requests/RunnerRequest'
import type RunnerStopped from '#application/responses/RunnerStopped'
import type TestsListed from '#application/responses/TestsListed'

/**
 * Builds a scheme and runs its tests: each attempt as it finishes, or `LiveProgressLost` once it can no longer tell them,
 * then one `RunnerStopped` with the results. Once `stop` succeeds it stops what runs, and still stops with the results
 * it has and the ending `stop` gives: `interrupted` for Ctrl-C, `cancelled` for `--bail`. `list` builds a scheme and
 * lists its tests instead, or stops with the errors of a build that failed.
 */
export default class TestRunner extends Context.Service<
  TestRunner,
  {
    readonly run: (
      request: RunnerRequest,
      stop: Effect.Effect<Extract<RunEnding, 'cancelled' | 'interrupted'>>,
    ) => Stream.Stream<TestAttempt | LiveProgressLost | RunnerStopped>
    readonly list: (request: RunnerRequest) => Effect.Effect<TestsListed | RunnerStopped>
  }
>()('@xct/application/ports/TestRunner') {}
