import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import type RunEvent from '@xct/domain/events/RunEvent'
import RunFinished from '@xct/domain/events/RunFinished'
import TestFinished from '@xct/domain/events/TestFinished'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Cause from 'effect/Cause'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import TestRunner from '#application/ports/TestRunner'
import RunTestsRequest from '#application/requests/RunTestsRequest'
import RunnerStopped from '#application/responses/RunnerStopped'
import TestAttempted from '#application/responses/TestAttempted'
import RunEvents from '#application/services/RunEvents'
import RunTestsUseCase from './RunTestsUseCase'

const issue = Issue.make({
  message: 'XCTAssertEqual failed: ("3") is not equal to ("4")',
  location: null,
})
const attempt = (identifier: string, status: 'passed' | 'failed') =>
  TestResult.make({
    id: TestId.fromIdentifier('SampleTests', identifier),
    status,
    duration: Duration.millis(5),
    issues: status === 'failed' ? [issue] : [],
    failedAttempts: 0,
    attachments: [],
  })
const request = RunTestsRequest.make({
  name: 'unit · iphone',
  scheme: 'Sample',
  destination: 'iPhone 18 Pro, iOS 27.3',
  passesWithNoTests: false,
  iteration: null,
})
const adds = attempt('ArithmeticTests/testAdds()', 'passed')
const subtractsFails = attempt('ArithmeticTests/testSubtracts()', 'failed')
const subtractsPasses = attempt('ArithmeticTests/testSubtracts()', 'passed')
const stopped = RunnerStopped.make({
  ending: 'tested',
  buildDuration: Duration.seconds(20),
  testDuration: Duration.seconds(3),
  errors: [],
})

const runTests = (outputs: ReadonlyArray<TestAttempted | RunnerStopped>) => {
  const published: Array<RunEvent> = []
  const ran = Effect.gen(function* () {
    const useCase = yield* RunTestsUseCase

    return yield* useCase.execute(request)
  }).pipe(
    Effect.provide(
      RunTestsUseCase.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.mock(TestRunner, { run: () => Stream.fromIterable(outputs) }),
            Layer.mock(RunEvents, {
              publishAll: events => Effect.sync(() => published.push(...events)),
            }),
          ),
        ),
      ),
    ),
  )

  return { ran, published }
}

describe(RunTestsUseCase, () => {
  it.effect(
    'tells each attempt as it finishes, then the report, where a retried test counts once',
    () =>
      Effect.gen(function* () {
        const { ran, published } = runTests([
          TestAttempted.make({ result: subtractsFails }),
          TestAttempted.make({ result: adds }),
          TestAttempted.make({ result: subtractsPasses }),
          stopped,
        ])

        const report = yield* ran

        expect(report).toStrictEqual(
          RunReport.make({ ...request, ...stopped, tests: [subtractsPasses, adds] }),
        )
        expect(published).toStrictEqual([
          TestFinished.make({ result: subtractsFails }),
          TestFinished.make({ result: adds }),
          TestFinished.make({ result: subtractsPasses }),
          RunFinished.make({ report }),
        ])
      }),
  )

  it.effect.each([
    {
      outputs: [TestAttempted.make({ result: adds })],
      defect: 'the test runner ended without saying how it stopped',
    },
    {
      outputs: [stopped, TestAttempted.make({ result: adds })],
      defect: 'the test runner went on after it stopped: TestAttempted',
    },
  ])('dies when $defect', ({ outputs, defect }) =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(runTests(outputs).ran)

      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect)
    }),
  )
})
