import * as Context from 'effect/Context'
import type * as Stream from 'effect/Stream'
import type RunTestsRequest from '#application/requests/RunTestsRequest'
import type RunnerStopped from '#application/responses/RunnerStopped'
import type TestAttempted from '#application/responses/TestAttempted'

/** Builds a scheme and runs its tests: each attempt as it finishes, then one `RunnerStopped`. */
export default class TestRunner extends Context.Service<
  TestRunner,
  {
    readonly run: (request: RunTestsRequest) => Stream.Stream<TestAttempted | RunnerStopped>
  }
>()('@xct/application/ports/TestRunner') {}
