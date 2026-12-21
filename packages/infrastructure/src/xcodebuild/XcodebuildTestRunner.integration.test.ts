import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import TestRunner from '@xct/application/ports/TestRunner'
import RunnerRequest from '@xct/application/requests/RunnerRequest'
import RunnerStopped from '@xct/application/responses/RunnerStopped'
import Destination from '@xct/domain/value-objects/Destination'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TargetCoverage from '@xct/domain/value-objects/TargetCoverage'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as ConfigProvider from 'effect/ConfigProvider'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import bunProcessLocks from '#infrastructure/locks/bunProcessLocks'
import projectArtifactsFolder from './projectArtifactsFolder'
import XcodebuildArtifacts from './XcodebuildArtifacts'
import XcodebuildTestRunner from './XcodebuildTestRunner'

const FIXTURES = `${import.meta.dirname}/../../../../Fixtures`
const BUILD_AND_TEST_TIMEOUT = 600_000
const isOff = Bun.env.XCT_INTEGRATION === undefined
const THIS_MAC = Destination.make({ argument: 'platform=macOS', label: 'macOS' })

type Stop = 'never' | 'atOnce' | 'atFirstAttempt'

const runFixture = (
  fixture: string,
  scheme: string,
  {
    testEnvironment = {},
    rerun = null,
    iteration = null,
    stop = 'never',
    leftByAnEarlierRun = [],
    blockAttachments = false,
    container = null,
    xcodebuildArgs = [],
    filters = [],
    workers = 1,
    updateSnapshots = false,
    ci = null,
    coverage = false,
  }: {
    testEnvironment?: Record<string, string>
    rerun?: RunnerRequest['rerun']
    iteration?: number | null
    stop?: Stop
    leftByAnEarlierRun?: ReadonlyArray<string>
    blockAttachments?: boolean
    container?: RunnerRequest['container']
    xcodebuildArgs?: ReadonlyArray<string>
    filters?: ReadonlyArray<string>
    workers?: number
    updateSnapshots?: boolean
    ci?: string | null
    coverage?: boolean
  } = {},
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const caches = yield* fileSystem.makeTempDirectoryScoped()
    const artifacts = `${caches}/${projectArtifactsFolder(`${FIXTURES}/${fixture}`)}`
    yield* Effect.forEach(
      leftByAnEarlierRun,
      file =>
        Effect.andThen(
          fileSystem.makeDirectory(`${artifacts}/${file.slice(0, file.lastIndexOf('/'))}`, {
            recursive: true,
          }),
          fileSystem.writeFileString(`${artifacts}/${file}`, ''),
        ),
      { concurrency: 'unbounded' },
    )
    const runner = yield* TestRunner.pipe(
      Effect.provide(
        XcodebuildTestRunner.pipe(
          Layer.provide(
            Layer.merge(
              Layer.succeed(XcodebuildArtifacts, { directory: caches }),
              bunProcessLocks(caches),
            ),
          ),
          Layer.provide(
            ConfigProvider.layer(ConfigProvider.fromEnv({ env: ci === null ? {} : { CI: ci } })),
          ),
        ),
      ),
    )
    const firstAttempt = yield* Deferred.make<void>()
    const stops: Record<Stop, Effect.Effect<'interrupted'>> = {
      never: Effect.never,
      atOnce: Effect.succeed('interrupted'),
      atFirstAttempt: Effect.as(Deferred.await(firstAttempt), 'interrupted'),
    }
    const output = yield* Stream.runCollect(
      runner
        .run(
          RunnerRequest.make({
            name: fixture,
            root: `${FIXTURES}/${fixture}`,
            folder: fixture,
            directory: `${FIXTURES}/${fixture}`,
            container,
            xcodebuildArgs,
            scheme,
            destinations: [
              THIS_MAC,
              ...Array.from({ length: workers - 1 }, (_, index) =>
                Destination.make({
                  argument: 'platform=macOS',
                  label: `macOS worker ${index + 2}`,
                }),
              ),
            ],
            filters,
            updateSnapshots,
            passesWithNoTests: false,
            iteration,
            coverage,
            testEnvironment,
            rerun,
          }),
          stops[stop],
        )
        .pipe(
          Stream.tap(event =>
            event instanceof TestAttempt
              ? Effect.andThen(
                  Deferred.succeed(firstAttempt, undefined),
                  blockAttachments
                    ? fileSystem.writeFileString(`${artifacts}/${fixture}/attachments`, '')
                    : Effect.void,
                )
              : Effect.void,
          ),
        ),
    )
    const stopped = output.at(-1)

    return stopped instanceof RunnerStopped
      ? { progress: output.slice(0, -1), stopped, artifacts }
      : yield* Effect.die(`the runner did not stop with RunnerStopped: ${stopped?._tag}`)
  })

layer(BunServices.layer, { excludeTestServices: true })(
  'XcodebuildTestRunner on the fixtures',
  it => {
    it.effect.skipIf(isOff)(
      'measures the line coverage of every target the tests ran, test targets included, by the target names',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', { coverage: true })

          expect([
            stopped.errors,
            stopped.coverage?.map(target => target.name),
            stopped.coverage?.find(target => target.name === 'Sample'),
          ]).toStrictEqual([
            [],
            ['Sample', 'SampleTests'],
            TargetCoverage.make({ name: 'Sample', coveredLines: 1, executableLines: 1 }),
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'measures no line coverage unless the request asks for it',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', { filters: ['testAdds'] })

          expect(stopped.coverage).toBeNull()
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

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
      'reports the tests that failed with their failures, and no error besides',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', {
            testEnvironment: { SAMPLE_FAIL: '1' },
          })

          expect([
            stopped.ending,
            stopped.errors,
            stopped.tests
              .filter(test => test.status === 'failed')
              .map(
                test =>
                  `${test.id.toString()}: ${test.issues.map(issue => issue.message).join(' | ')}`,
              )
              .toSorted(),
          ]).toStrictEqual([
            'tested',
            [],
            [
              'SampleTests/Addition/failsOnPurpose(): Expectation failed: Sample.add(1, 1) == 3\nSample.add(1, 1) → 2',
              'SampleTests/ArithmeticTests/testFailsOnPurpose(): XCTAssertEqual failed: ("4") is not equal to ("5") - two and two',
            ],
          ])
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

    it.effect.skipIf(isOff)(
      'stops a build that is asked to stop as interrupted, with no tests',
      () =>
        Effect.gen(function* () {
          const { progress, stopped } = yield* runFixture('Sample', 'Sample', { stop: 'atOnce' })

          expect([progress, stopped.ending, stopped.tests, stopped.errors]).toStrictEqual([
            [],
            'interrupted',
            [],
            [],
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'stops tests that are asked to stop as interrupted, with the results of the tests that ran',
      () =>
        Effect.gen(function* () {
          const { progress, stopped } = yield* runFixture('Sample', 'Sample', {
            testEnvironment: { SAMPLE_SLOW: '120' },
            stop: 'atFirstAttempt',
          })
          const results = stopped.tests.map(test => `${test.id.toString()} ${test.status}`)

          expect([stopped.ending, progress.length > 0]).toStrictEqual(['interrupted', true])
          expect(results).toContain('SampleTests/ArithmeticTests/testAdds() passed')
          expect(results).not.toContain('SampleTests/ArithmeticTests/testTakesTime() passed')
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'counts the test a stop killed as skipped, as vitest skips the tests a cancelled run did not finish',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', {
            testEnvironment: { SAMPLE_SLOW: '120' },
            stop: 'atFirstAttempt',
          })

          expect(
            stopped.tests
              .filter(test => test.id.toString() === 'SampleTests/ArithmeticTests/testTakesTime()')
              .map(test => [test.status, test.issues]),
          ).toStrictEqual([['skipped', []]])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'retries a test that failed until it passes, and reports it as flaky with the failure of its first run',
      () =>
        Effect.gen(function* () {
          const { progress, stopped } = yield* runFixture('Sample', 'Sample', {
            testEnvironment: { SAMPLE_FLAKY: '1' },
            rerun: { _tag: 'RetryOnFailure', retries: 1 },
          })
          const flaky = stopped.tests.find(
            test => test.id.toString() === 'SampleTests/FlakyTests/testPassesOnRetry()',
          )

          expect([
            progress
              .filter(
                event =>
                  event instanceof TestAttempt && event.id.toString() === flaky?.id.toString(),
              )
              .map(event => event instanceof TestAttempt && event.status),
            flaky?.isFlaky,
            flaky?.failedAttempts,
            flaky?.issues.map(issue => issue.message),
          ]).toStrictEqual([
            ['failed', 'passed'],
            true,
            1,
            ['XCTAssertGreaterThan failed: ("1") is not greater than ("1") - fails the first time'],
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'repeats every test until it fails, as many runs as asked, in the folder of its iteration',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const { progress, stopped, artifacts } = yield* runFixture('Sample', 'Sample', {
            rerun: { _tag: 'RepeatUntilFailure', runs: 3 },
            iteration: 2,
          })

          expect([
            stopped.ending,
            progress.filter(
              event =>
                event instanceof TestAttempt
                && event.id.toString() === 'SampleTests/ArithmeticTests/testAdds()',
            ).length,
            yield* fileSystem.exists(`${artifacts}/Sample-iteration-2/test.xcresult`),
          ]).toStrictEqual(['tested', 3, true])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'keeps what a failed test attached in the folder of its run',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const { stopped, artifacts } = yield* runFixture('Sample', 'Sample', {
            testEnvironment: { SAMPLE_FAIL: '1' },
          })
          const files =
            stopped.tests.find(
              test => test.id.toString() === 'SampleTests/ArithmeticTests/testFailsOnPurpose()',
            )?.attachments ?? []

          expect([
            files.map(file => file.startsWith(`${artifacts}/Sample/attachments/`)),
            yield* Effect.forEach(files, file => fileSystem.readFileString(file), {
              concurrency: 'unbounded',
            }),
          ]).toStrictEqual([[true], ['two and two']])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'starts each run in its folder emptied of what an earlier run left there',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const { artifacts } = yield* runFixture('Sample', 'Sample', {
            leftByAnEarlierRun: ['Sample/attachments/earlier.png', 'Sample/earlier.log'],
          })

          expect([
            yield* fileSystem.exists(`${artifacts}/Sample/attachments/earlier.png`),
            yield* fileSystem.exists(`${artifacts}/Sample/earlier.log`),
          ]).toStrictEqual([false, false])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'reports the failed tests without their attachments, and why, when xcresulttool cannot export them',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', {
            testEnvironment: { SAMPLE_FAIL: '1' },
            blockAttachments: true,
          })

          expect([
            stopped.tests.filter(test => test.status === 'failed').map(test => test.attachments),
            stopped.errors.map(issue =>
              issue.message.startsWith('cannot export the attachments of the failed tests: '),
            ),
          ]).toStrictEqual([[[], []], [true]])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'opens the project a run names',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('App', 'Nope', {
            container: { _tag: 'Project', path: `${FIXTURES}/App/App.xcodeproj` },
          })

          expect(stopped.errors.map(issue => issue.message)).toStrictEqual([
            'The project named "App" does not contain a scheme named "Nope". The "-list" option can be used to find the names of the schemes in the project.',
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'opens the workspace a run names',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('App', 'Nope', {
            container: {
              _tag: 'Workspace',
              path: `${FIXTURES}/App/App.xcodeproj/project.xcworkspace`,
            },
          })

          expect(stopped.errors.map(issue => issue.message)).toStrictEqual([
            'The workspace named "App" does not contain a scheme named "Nope". The "-list" option can be used to find the names of the schemes in the workspace.',
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'tells swift-snapshot-testing to rewrite the references that no longer match when asked to update snapshots',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', {
            updateSnapshots: true,
            xcodebuildArgs: ['-only-testing:SampleTests/ArithmeticTests/testFailsOnPurpose()'],
          })

          expect(
            stopped.tests.flatMap(test => test.issues.map(issue => issue.message)),
          ).toStrictEqual([expect.stringContaining('snapshots record')])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'counts a test whose only failure is the snapshot swift-snapshot-testing recorded as passed, as vitest does',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          yield* fileSystem.remove(`${FIXTURES}/Snapshots/Tests/SnapshotsTests/__Snapshots__`, {
            recursive: true,
            force: true,
          })

          const { stopped } = yield* runFixture('Snapshots', 'Snapshots-Package')

          expect([
            stopped.tests.map(test => [test.id.toString(), test.status]),
            stopped.errors,
          ]).toStrictEqual([[['SnapshotsTests/GreetingTests/testGreets()', 'passed']], []])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'tells swift-snapshot-testing to record nothing on CI, as vitest does',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const references = `${FIXTURES}/Snapshots/Tests/SnapshotsTests/__Snapshots__`
          yield* fileSystem.remove(references, { recursive: true, force: true })

          const { stopped } = yield* runFixture('Snapshots', 'Snapshots-Package', { ci: 'true' })

          expect([
            stopped.tests.map(test => test.status),
            yield* fileSystem.exists(`${references}/GreetingTests/testGreets.1.txt`),
          ]).toStrictEqual([['failed'], false])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'lets swift-snapshot-testing record a missing snapshot when CI is empty, false or 0',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const references = `${FIXTURES}/Snapshots/Tests/SnapshotsTests/__Snapshots__`
          const statuses = yield* Effect.forEach(
            ['', 'false', '0'],
            ci =>
              Effect.gen(function* () {
                yield* fileSystem.remove(references, { recursive: true, force: true })
                const { stopped } = yield* runFixture('Snapshots', 'Snapshots-Package', { ci })
                return stopped.tests.map(test => test.status)
              }),
            { concurrency: 1 },
          )

          expect(statuses).toStrictEqual([['passed'], ['passed'], ['passed']])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'rewrites the snapshots that no longer match on CI too when asked to update snapshots',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', {
            updateSnapshots: true,
            ci: 'true',
            xcodebuildArgs: ['-only-testing:SampleTests/ArithmeticTests/testFailsOnPurpose()'],
          })

          expect(
            stopped.tests.flatMap(test => test.issues.map(issue => issue.message)),
          ).toStrictEqual([expect.stringContaining('snapshots record')])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'tells while the run goes that a test whose only failure is a recorded snapshot passed',
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          yield* fileSystem.remove(`${FIXTURES}/Snapshots/Tests/SnapshotsTests/__Snapshots__`, {
            recursive: true,
            force: true,
          })

          const { progress } = yield* runFixture('Snapshots', 'Snapshots-Package')

          expect(
            progress.map(
              event => event instanceof TestAttempt && [event.id.toString(), event.status],
            ),
          ).toStrictEqual([['SnapshotsTests/GreetingTests/testGreets()', 'passed']])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'passes the arguments a run gives xcodebuild',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', {
            xcodebuildArgs: ['-only-testing:SampleTests/ArithmeticTests/testAdds()'],
          })

          expect(stopped.tests.map(test => test.id.toString())).toStrictEqual([
            'SampleTests/ArithmeticTests/testAdds()',
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'tests only the tests whose identifier contains a filter',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', {
            filters: ['Addition/Nested/', 'testSkips'],
          })

          expect(
            stopped.tests.map(test => `${test.id.toString()} ${test.status}`).toSorted(),
          ).toStrictEqual([
            'SampleTests/Addition/Nested/addsNegative() passed',
            'SampleTests/ArithmeticTests/testSkips() skipped',
          ])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      'finds no tests when no identifier contains a filter, and runs none',
      () =>
        Effect.gen(function* () {
          const { stopped } = yield* runFixture('Sample', 'Sample', { filters: ['NoSuchSuite/'] })

          expect([stopped.ending, stopped.tests, stopped.errors]).toStrictEqual(['tested', [], []])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )

    it.effect.skipIf(isOff)(
      "splits the suites between workers, then merges their results and logs into the run's, and keeps the durations",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const { stopped, artifacts } = yield* runFixture('Sample', 'Sample', { workers: 2 })
          const log = yield* fileSystem.readFileString(stopped.log)
          const timings = JSON.parse(
            yield* fileSystem.readFileString(`${artifacts}/timings/Sample.json`),
          )

          expect([
            stopped.ending,
            stopped.errors,
            stopped.tests.length,
            stopped.log,
            log.includes('==== worker 1: macOS'),
            log.includes('==== worker 2: macOS worker 2'),
            Object.keys(timings).length,
          ]).toStrictEqual(['tested', [], 10, `${artifacts}/Sample/test.log`, true, true, 8])
        }),
      BUILD_AND_TEST_TIMEOUT,
    )
  },
)
