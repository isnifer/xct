import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import LiveProgressLost from '@xct/domain/events/LiveProgressLost'
import type RunEvent from '@xct/domain/events/RunEvent'
import RunFinished from '@xct/domain/events/RunFinished'
import TestAttempted from '@xct/domain/events/TestAttempted'
import Issue from '@xct/domain/value-objects/Issue'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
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
import RunEvents from '#application/services/RunEvents'
import RunTestsUseCase from './RunTestsUseCase'

const attempt = (identifier: string, status: 'passed' | 'failed') =>
  TestAttempt.make({
    id: TestId.fromIdentifier('SampleTests', identifier),
    status,
    duration: Duration.millis(5),
  })
const request = RunTestsRequest.make({
  name: 'unit · iphone',
  directory: '/work',
  container: null,
  scheme: 'Sample',
  destination: 'iPhone 18 Pro, iOS 27.3',
  passesWithNoTests: false,
  iteration: null,
  xcodebuildArgs: [],
  testEnvironment: {},
  rerun: null,
})
const adds = attempt('ArithmeticTests/testAdds()', 'passed')
const subtractsFails = attempt('ArithmeticTests/testSubtracts()', 'failed')
const subtractsPasses = attempt('ArithmeticTests/testSubtracts()', 'passed')
const results = [
  TestResult.make({
    id: subtractsPasses.id,
    status: 'passed',
    duration: Duration.millis(5),
    issues: [
      Issue.make({ message: 'XCTAssertEqual failed: ("3") is not equal to ("4")', location: null }),
    ],
    failedAttempts: 1,
    attachments: [],
  }),
  TestResult.make({
    id: adds.id,
    status: 'passed',
    duration: Duration.millis(5),
    issues: [],
    failedAttempts: 0,
    attachments: [],
  }),
]
const stopped = RunnerStopped.make({
  ending: 'tested',
  buildDuration: Duration.seconds(20),
  testDuration: Duration.seconds(3),
  tests: results,
  errors: [],
})

const runTests = (outputs: ReadonlyArray<TestAttempt | LiveProgressLost | RunnerStopped>) => {
  const published: Array<RunEvent> = []
  const ran = Effect.gen(function* () {
    const useCase = yield* RunTestsUseCase

    return yield* useCase.execute(request, Effect.never)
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
    'tells each attempt as it finishes, then the report of the results the runner gives at its end',
    () =>
      Effect.gen(function* () {
        const { ran, published } = runTests([subtractsFails, adds, subtractsPasses, stopped])

        const report = yield* ran

        expect(report).toStrictEqual(RunReport.make({ ...request, ...stopped }))
        expect(published).toStrictEqual([
          TestAttempted.make({ attempt: subtractsFails }),
          TestAttempted.make({ attempt: adds }),
          TestAttempted.make({ attempt: subtractsPasses }),
          RunFinished.make({ report }),
        ])
      }),
  )

  it.effect(
    'tells that the live progress is lost, and still reports the results the runner gives at its end',
    () =>
      Effect.gen(function* () {
        const lost = LiveProgressLost.make({ reason: 'testFinished is read by its own schema' })
        const { ran, published } = runTests([adds, lost, stopped])

        const report = yield* ran

        expect(report).toStrictEqual(RunReport.make({ ...request, ...stopped }))
        expect(published).toStrictEqual([
          TestAttempted.make({ attempt: adds }),
          lost,
          RunFinished.make({ report }),
        ])
      }),
  )

  it.effect.each([
    {
      outputs: [adds],
      defect: 'the test runner ended without saying how it stopped',
    },
    {
      outputs: [stopped, adds],
      defect: 'the test runner went on after it stopped: TestAttempt',
    },
  ])('dies when $defect', ({ outputs, defect }) =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(runTests(outputs).ran)

      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect)
    }),
  )
})
