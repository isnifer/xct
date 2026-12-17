import type LiveProgressLost from '@xct/domain/events/LiveProgressLost'
import type TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type * as Stream from 'effect/Stream'
import type RunTestsRequest from '#application/requests/RunTestsRequest'
import type RunnerStopped from '#application/responses/RunnerStopped'

/**
 * Builds a scheme and runs its tests: each attempt as it finishes, or `LiveProgressLost` once it can no longer tell them,
 * then one `RunnerStopped` with the results. Once `stop` succeeds it stops what runs, and still stops with the results
 * it has.
 */
export default class TestRunner extends Context.Service<
  TestRunner,
  {
    readonly run: (
      request: RunTestsRequest,
      stop: Effect.Effect<void>,
    ) => Stream.Stream<TestAttempt | LiveProgressLost | RunnerStopped>
  }
>()('@xct/application/ports/TestRunner') {}
