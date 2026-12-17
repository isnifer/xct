import type TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Context from 'effect/Context'
import type * as Stream from 'effect/Stream'
import type RunTestsRequest from '#application/requests/RunTestsRequest'
import type RunnerStopped from '#application/responses/RunnerStopped'

/** Builds a scheme and runs its tests: each attempt as it finishes, then one `RunnerStopped` with the results. */
export default class TestRunner extends Context.Service<
  TestRunner,
  {
    readonly run: (request: RunTestsRequest) => Stream.Stream<TestAttempt | RunnerStopped>
  }
>()('@xct/application/ports/TestRunner') {}
