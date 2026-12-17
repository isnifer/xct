import Run from '@xct/domain/entities/Run'
import RunReport from '@xct/domain/entities/RunReport'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Stream from 'effect/Stream'
import TestRunner from '#application/ports/TestRunner'
import type RunTestsRequest from '#application/requests/RunTestsRequest'
import RunEvents from '#application/services/RunEvents'

export default class RunTestsUseCase extends Context.Service<
  RunTestsUseCase,
  {
    readonly execute: (
      request: RunTestsRequest,
      stop: Effect.Effect<void>,
    ) => Effect.Effect<RunReport>
  }
>()('@xct/application/usecases/RunTestsUseCase') {
  static readonly layer = Layer.effect(
    RunTestsUseCase,
    Effect.gen(function* () {
      const runner = yield* TestRunner
      const events = yield* RunEvents

      return RunTestsUseCase.of({
        execute: Effect.fn('RunTestsUseCase.execute')(function* (
          request: RunTestsRequest,
          stop: Effect.Effect<void>,
        ) {
          const ended = yield* Stream.runFoldEffect(
            runner.run(request, stop),
            (): Run | RunReport => Run.make({ ...request, attempts: [] }),
            (state, output) =>
              state instanceof RunReport
                ? Effect.die(`the test runner went on after it stopped: ${output._tag}`)
                : Match.valueTags(output, {
                    TestAttempt: attempt => {
                      const { run, events: recorded } = state.recordAttempt(attempt)
                      return Effect.as(events.publishAll(recorded), run)
                    },
                    LiveProgressLost: lost => Effect.as(events.publishAll([lost]), state),
                    RunnerStopped: ({ ending, buildDuration, testDuration, tests, errors }) => {
                      const { report, events: recorded } = state.finish({
                        ending,
                        buildDuration,
                        testDuration,
                        tests,
                        errors,
                      })
                      return Effect.as(events.publishAll(recorded), report)
                    },
                  }),
          )

          return ended instanceof RunReport
            ? ended
            : yield* Effect.die('the test runner ended without saying how it stopped')
        }),
      })
    }),
  )
}
