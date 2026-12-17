import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import TestRunner from '@xct/application/ports/TestRunner'
import RunTestsRequest from '@xct/application/requests/RunTestsRequest'
import RunnerStopped from '@xct/application/responses/RunnerStopped'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import XcodebuildProject from './XcodebuildProject'
import XcodebuildTestRunner from './XcodebuildTestRunner'

const SAMPLE = `${import.meta.dirname}/../../../../Fixtures/Sample`
const BUILD_AND_TEST_TIMEOUT = 600_000

layer(BunServices.layer, { excludeTestServices: true })(
  'XcodebuildTestRunner on the Sample package',
  it => {
    it.effect.skipIf(Bun.env.XCT_INTEGRATION === undefined)(
      'reports each attempt as it finishes, then the results of the result bundle',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const artifacts = yield* fileSystem.makeTempDirectoryScoped()

          const output = yield* Effect.gen(function* () {
            const runner = yield* TestRunner
            return yield* Stream.runCollect(
              runner.run(
                RunTestsRequest.make({
                  name: 'sample',
                  scheme: 'Sample',
                  destination: 'platform=macOS',
                  passesWithNoTests: false,
                  iteration: null,
                }),
              ),
            )
          }).pipe(
            Effect.provide(
              XcodebuildTestRunner.pipe(
                Layer.provide(Layer.succeed(XcodebuildProject, { directory: SAMPLE, artifacts })),
              ),
            ),
          )

          const attempts = output.filter(event => event instanceof TestAttempt)
          const stopped = output.at(-1)

          expect(stopped).toBeInstanceOf(RunnerStopped)
          expect(output.slice(0, -1)).toStrictEqual(attempts)
          expect(
            stopped instanceof RunnerStopped && [
              stopped.ending,
              stopped.errors,
              stopped.tests.map(test => `${test.id.toString()} ${test.status}`).toSorted(),
            ],
          ).toStrictEqual([
            'tested',
            [],
            [
              'SampleTests/ArithmeticTests/testAdds() passed',
              'SampleTests/ArithmeticTests/testFailsOnPurpose() passed',
              'SampleTests/ArithmeticTests/testSkips() skipped',
              'SampleTests/ArithmeticTests/testTakesTime() passed',
              'SampleTests/Addition/Nested/addsNegative() passed',
              'SampleTests/Addition/disabled() skipped',
              'SampleTests/Addition/addsArguments(value:) passed',
              'SampleTests/Addition/failsOnPurpose() passed',
              'SampleTests/FlakyTests/testPassesOnRetry() passed',
              'SampleTests/Addition/addsZero() passed',
            ].toSorted(),
          ])
          expect(new Set(attempts.map(attempt => attempt.id.toString()))).toStrictEqual(
            new Set(
              stopped instanceof RunnerStopped ? stopped.tests.map(test => test.id.toString()) : [],
            ),
          )
        }),
      BUILD_AND_TEST_TIMEOUT,
    )
  },
)
