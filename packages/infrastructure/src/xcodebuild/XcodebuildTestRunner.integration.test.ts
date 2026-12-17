import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import TestRunner from '@xct/application/ports/TestRunner'
import RunTestsRequest from '@xct/application/requests/RunTestsRequest'
import RunnerStopped from '@xct/application/responses/RunnerStopped'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import XcodebuildProject from './XcodebuildProject'
import XcodebuildTestRunner from './XcodebuildTestRunner'

const FIXTURES = `${import.meta.dirname}/../../../../Fixtures`
const BUILD_AND_TEST_TIMEOUT = 600_000
const isOff = Bun.env.XCT_INTEGRATION === undefined

const runFixture = (fixture: string, scheme: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const artifacts = yield* fileSystem.makeTempDirectoryScoped()
    const runner = yield* TestRunner.pipe(
      Effect.provide(
        XcodebuildTestRunner.pipe(
          Layer.provide(
            Layer.succeed(XcodebuildProject, { directory: `${FIXTURES}/${fixture}`, artifacts }),
          ),
        ),
      ),
    )
    const output = yield* Stream.runCollect(
      runner.run(
        RunTestsRequest.make({
          name: fixture,
          scheme,
          destination: 'platform=macOS',
          passesWithNoTests: false,
          iteration: null,
        }),
      ),
    )
    const stopped = output.at(-1)

    return stopped instanceof RunnerStopped
      ? { progress: output.slice(0, -1), stopped }
      : yield* Effect.die(`the runner did not stop with RunnerStopped: ${stopped?._tag}`)
  })

layer(BunServices.layer, { excludeTestServices: true })(
  'XcodebuildTestRunner on the fixtures',
  it => {
    it.effect.skipIf(isOff)(
      'reports each attempt of the Sample package as it finishes, then the results of the result bundle',
      () =>
        Effect.gen(function* () {
          const { progress, stopped } = yield* runFixture('Sample', 'Sample')
          const attempts = progress.filter(event => event instanceof TestAttempt)

          expect(attempts).toStrictEqual(progress)
          expect([
            stopped.ending,
            stopped.errors,
            Duration.isGreaterThan(stopped.buildDuration, Duration.zero),
            stopped.tests.map(test => `${test.id.toString()} ${test.status}`).toSorted(),
          ]).toStrictEqual([
            'tested',
            [],
            true,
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
            new Set(stopped.tests.map(test => test.id.toString())),
          )
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'stops the Broken package at its build, with the compiler error and where it points',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const { progress, stopped } = yield* runFixture('Broken', 'Broken-Package')

          expect([progress, stopped.ending, stopped.tests, stopped.errors]).toStrictEqual([
            [],
            'buildFailed',
            [],
            [
              Issue.make({
                message: "Cannot convert value of type 'String' to specified type 'Int'",
                location: SourceLocation.make({
                  file: yield* fileSystem.realPath(
                    `${FIXTURES}/Broken/Sources/Broken/Broken.swift`,
                  ),
                  line: 1,
                  column: 26,
                }),
              }),
            ],
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'stops a build of a scheme the package does not have with the error xcodebuild prints, not its exit code',
      () =>
        Effect.gen(function* () {
          const { progress, stopped } = yield* runFixture('Sample', 'Nope')

          expect([progress, stopped.ending, stopped.errors]).toStrictEqual([
            [],
            'buildFailed',
            [
              Issue.make({
                message:
                  'The workspace named "Sample" does not contain a scheme named "Nope". The "-list" option can be used to find the names of the schemes in the workspace.',
                location: null,
              }),
            ],
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )
  },
)
