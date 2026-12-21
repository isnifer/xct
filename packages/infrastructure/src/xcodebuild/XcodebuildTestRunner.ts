import ArtifactNotWritten from '@xct/application/errors/ArtifactNotWritten'
import TestRunner from '@xct/application/ports/TestRunner'
import type RunnerRequest from '@xct/application/requests/RunnerRequest'
import RunnerStopped from '@xct/application/responses/RunnerStopped'
import TestsListed from '@xct/application/responses/TestsListed'
import TestsDiscovered from '@xct/domain/events/TestsDiscovered'
import type Destination from '@xct/domain/value-objects/Destination'
import Issue from '@xct/domain/value-objects/Issue'
import Snapshot from '@xct/domain/value-objects/Snapshot'
import TargetCoverage from '@xct/domain/value-objects/TargetCoverage'
import * as Config from 'effect/Config'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Path from 'effect/Path'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Schema from 'effect/Schema'
import * as Semaphore from 'effect/Semaphore'
import * as SemVer from 'effect/SemVer'
import * as Stream from 'effect/Stream'
import explainPlatformError from '#infrastructure/explainPlatformError'
import ProcessLocks from '#infrastructure/locks/ProcessLocks'
import captureCommand from '#infrastructure/process/captureCommand'
import writeFileWhole from '#infrastructure/writeFileWhole'
import explainTestRunExit from '#infrastructure/xcodebuild/explainTestRunExit'
import findLogErrors from '#infrastructure/xcodebuild/findLogErrors'
import followTestAttempts from '#infrastructure/xcodebuild/followTestAttempts'
import listTestIdentifiers from '#infrastructure/xcodebuild/listTestIdentifiers'
import projectArtifactsFolder from '#infrastructure/xcodebuild/projectArtifactsFolder'
import readSnapshotChange from '#infrastructure/xcodebuild/readSnapshotChange'
import readSnapshotFile from '#infrastructure/xcodebuild/readSnapshotFile'
import settleRecordedSnapshot from '#infrastructure/xcodebuild/settleRecordedSnapshot'
import skipTestKilledByStop from '#infrastructure/xcodebuild/skipTestKilledByStop'
import splitIntoShards from '#infrastructure/xcodebuild/splitIntoShards'
import startXcodebuild from '#infrastructure/xcodebuild/startXcodebuild'
import TestEnumeration from '#infrastructure/xcodebuild/TestEnumeration'
import XcodebuildArtifacts from '#infrastructure/xcodebuild/XcodebuildArtifacts'
import attachExportedFiles from '#infrastructure/xcresult/attachExportedFiles'
import AttachmentsManifest from '#infrastructure/xcresult/AttachmentsManifest'
import BuildErrors from '#infrastructure/xcresult/BuildErrors'
import TestResults from '#infrastructure/xcresult/TestResults'
import XcresultSchemaVersion from '#infrastructure/xcresult/XcresultSchemaVersion'

/** The error a result bundle holds for a build that failed before the compiler ran, such as a missing scheme. */
const isExitCodeOnly = (issue: Issue) =>
  issue.message.startsWith('xcodebuild encountered an error (')

/**
 * What an Xcode tool printed, or an issue with what it said when it failed, such as on a result bundle a full disk or a
 * killed xcodebuild left unfinished.
 */
const runXcodeTool = (tool: ReadonlyArray<string>, options: ReadonlyArray<string>) =>
  captureCommand(ChildProcess.make('xcrun', [...tool, ...options])).pipe(
    Effect.map(({ stdout, stderr, exitCode }) =>
      exitCode === 0
        ? stdout
        : Issue.make({
            message: `xcrun ${tool.join(' ')} exited with ${exitCode}: ${stderr.split('\n')[0]}`,
            location: null,
          }),
    ),
  )

/** The variable swift-snapshot-testing reads its record mode from: `failed` rewrites the references that do not match, `never` records nothing. */
const SNAPSHOT_RECORD_MODE = 'SNAPSHOT_TESTING_RECORD'
const decodeBuildErrors = Schema.decodeEffect(Schema.fromJsonString(BuildErrors))
const decodeSchemaVersion = Schema.decodeEffect(XcresultSchemaVersion)
const decodeAttachmentsManifest = Schema.decodeEffect(Schema.fromJsonString(AttachmentsManifest))
const decodeTestResults = Schema.decodeEffect(Schema.fromJsonString(TestResults))
const decodeEnumeration = Schema.decodeEffect(Schema.fromJsonString(TestEnumeration))
const decodeCoverageReport = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ targets: Schema.Array(TargetCoverage) })),
)
const Timings = Schema.Record(Schema.String, Schema.Finite)
const decodeTimings = Schema.decodeEffect(Schema.fromJsonString(Timings))
const encodeTimings = Schema.encodeEffect(Schema.fromJsonString(Timings))

/**
 * Builds a scheme for testing, then runs its tests without building: each attempt as the result stream reports it,
 * then the results the result bundle holds once xcodebuild exits. A failed build stops with the errors of its bundle; a
 * stop interrupts xcodebuild like Ctrl-C and still gives the results of the tests that ran. Builds take turns, each in
 * a build folder no other run uses meanwhile. Filters and workers list the tests first: workers split them by the
 * durations of earlier runs, and their result bundles and logs are merged into the run's.
 */
const XcodebuildTestRunner = Layer.effect(
  TestRunner,
  Effect.gen(function* () {
    const artifactsRoot = yield* XcodebuildArtifacts
    const locks = yield* ProcessLocks
    const fileSystem = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const spawner = yield* ChildProcessSpawner
    const services = yield* Effect.context<FileSystem.FileSystem | ChildProcessSpawner>()
    const schemaVersion = yield* spawner
      .string(ChildProcess.make('xcrun', ['xcresulttool', 'help', 'get', 'test-results', 'tests']))
      .pipe(Effect.flatMap(decodeSchemaVersion), Effect.map(SemVer.format), Effect.orDie)
    const onCi = Option.exists(
      yield* Config.option(Config.String('CI')).pipe(Effect.orDie),
      ci => ci !== 'false' && ci !== '0',
    )
    const buildTurn = yield* Semaphore.make(1)
    const buildFoldersInUse = new Set<string>()

    const takeBuildFolder = Effect.fn('XcodebuildTestRunner.takeBuildFolder')(function* (
      project: string,
    ) {
      for (let copy = 1; ; copy += 1) {
        const key = `build ${copy} ${project}`
        const free = !buildFoldersInUse.has(key)
        buildFoldersInUse.add(key)
        if (free && (yield* locks.acquire(key))) {
          yield* Effect.addFinalizer(() => Effect.sync(() => buildFoldersInUse.delete(key)))
          return copy === 1 ? `${project}/DerivedData` : `${project}/DerivedData-${copy}`
        }
        if (free) {
          buildFoldersInUse.delete(key)
        }
      }
    })

    /** The run's folder of artifacts, or a copy of it while another xct process keeps its own run there. */
    const takeArtifactsFolder = Effect.fn('XcodebuildTestRunner.takeArtifactsFolder')(function* (
      folder: string,
    ) {
      for (let copy = 1; ; copy += 1) {
        const taken = copy === 1 ? folder : `${folder}-copy-${copy}`
        if (yield* locks.acquire(`artifacts ${taken}`)) {
          return taken
        }
      }
    })

    /** The run's emptied folder of artifacts no other xct process uses meanwhile, a build folder no other run uses meanwhile unless the arguments of the run name one, and the arguments that say what xcodebuild builds and tests on a destination. */
    const prepare = Effect.fn('XcodebuildTestRunner.prepare')(function* (request: RunnerRequest) {
      const project = `${artifactsRoot.directory}/${projectArtifactsFolder(request.root)}`
      const artifacts = yield* takeArtifactsFolder(
        `${project}/${request.folder}${request.iteration === null ? '' : `-iteration-${request.iteration}`}`,
      )
      const buildFolder = request.xcodebuildArgs.includes('-derivedDataPath')
        ? []
        : ['-derivedDataPath', yield* takeBuildFolder(project)]
      yield* fileSystem.remove(artifacts, { recursive: true, force: true }).pipe(
        Effect.andThen(fileSystem.makeDirectory(artifacts, { recursive: true })),
        Effect.mapError(
          error => new ArtifactNotWritten({ file: artifacts, reason: explainPlatformError(error) }),
        ),
      )
      return {
        project,
        artifacts,
        target: (destination: Destination) => [
          ...(request.container === null
            ? []
            : Match.valueTags(request.container, {
                Project: ({ path: projectPath }) => ['-project', projectPath],
                Workspace: ({ path: workspacePath }) => ['-workspace', workspacePath],
              })),
          '-scheme',
          request.scheme,
          '-destination',
          destination.argument,
          ...buildFolder,
          ...(request.coverage ? ['-enableCodeCoverage', 'YES'] : []),
          ...request.xcodebuildArgs,
        ],
      }
    })

    /** Builds for testing on the first destination, taking turns with the other builds: how long it took, and how the runner stops when the build failed or a stop came meanwhile. */
    const buildForTesting = Effect.fn('XcodebuildTestRunner.buildForTesting')(function* (
      request: RunnerRequest,
      artifacts: string,
      target: (destination: Destination) => ReadonlyArray<string>,
      stopRequested: Deferred.Deferred<'cancelled' | 'interrupted'>,
    ) {
      const buildBundle = `${artifacts}/build.xcresult`
      const buildLog = `${artifacts}/build.log`
      const [buildDuration, buildStatus] = yield* buildTurn.withPermit(
        Effect.gen(function* () {
          const build = yield* startXcodebuild({
            arguments: [
              'build-for-testing',
              ...target(request.destinations[0]),
              '-resultBundlePath',
              buildBundle,
            ],
            directory: request.directory,
            log: buildLog,
            testEnvironment: {},
          })
          const interruptingBuild = yield* Deferred.await(stopRequested).pipe(
            Effect.andThen(build.interrupt),
            Effect.forkScoped,
          )
          const built = yield* Effect.timed(build.exitStatus)
          yield* Fiber.interrupt(interruptingBuild)
          return built
        }),
      )
      if (yield* Deferred.isDone(stopRequested)) {
        return {
          buildDuration,
          stopped: RunnerStopped.make({
            ending: yield* Deferred.await(stopRequested),
            buildDuration,
            testDuration: Duration.zero,
            tests: [],
            snapshots: [],
            coverage: null,
            errors: [],
            log: buildLog,
          }),
        }
      }
      if (
        Match.valueTags(buildStatus, {
          Exited: ({ code }) => code !== 0,
          Signaled: () => true,
        })
      ) {
        const bundleRead = (yield* fileSystem.exists(buildBundle))
          ? yield* runXcodeTool(['xcresulttool', 'get', 'build-results'], ['--path', buildBundle])
          : null
        const bundleErrors =
          typeof bundleRead === 'string'
            ? yield* decodeBuildErrors(bundleRead)
            : bundleRead === null
              ? []
              : [bundleRead]
        const logErrors = findLogErrors(yield* fileSystem.readFileString(buildLog))
        return {
          buildDuration,
          stopped: RunnerStopped.make({
            ending: 'buildFailed',
            buildDuration,
            testDuration: Duration.zero,
            tests: [],
            snapshots: [],
            coverage: null,
            errors:
              logErrors.length > 0
                ? [...bundleErrors.filter(issue => !isExitCodeOnly(issue)), ...logErrors]
                : bundleErrors,
            log: buildLog,
          }),
        }
      }
      return { buildDuration, stopped: null }
    })

    /** The built tests xcodebuild lists on the first destination, those a filter of the request matches, and what went wrong while it listed them. */
    const enumerateTests = Effect.fn('XcodebuildTestRunner.enumerateTests')(function* (
      request: RunnerRequest,
      artifacts: string,
      target: (destination: Destination) => ReadonlyArray<string>,
    ) {
      const output = `${artifacts}/tests.json`
      const log = `${artifacts}/enumerate-tests.log`
      const listed = yield* startXcodebuild({
        arguments: [
          'test-without-building',
          ...target(request.destinations[0]),
          '-enumerate-tests',
          '-test-enumeration-format',
          'json',
          '-test-enumeration-output-path',
          output,
        ],
        directory: request.directory,
        log,
        testEnvironment: request.testEnvironment,
      })
      const status = yield* listed.exitStatus
      const enumeration = Match.valueTags(status, {
        Exited: ({ code }) => code === 0,
        Signaled: () => false,
      })
        ? yield* decodeEnumeration(yield* fileSystem.readFileString(output))
        : null
      const errors =
        enumeration === null
          ? explainTestRunExit(status, [], yield* fileSystem.readFileString(log))
          : (enumeration.errors ?? []).map(message => Issue.make({ message, location: null }))
      const identifiers = enumeration === null ? [] : listTestIdentifiers(enumeration)
      return {
        log,
        errors,
        selected:
          request.filters.length === 0
            ? identifiers
            : identifiers.filter(identifier =>
                request.filters.some(filter => identifier.includes(filter)),
              ),
      }
    })

    return TestRunner.of({
      list: request =>
        Effect.scoped(
          Effect.gen(function* () {
            const { artifacts, target } = yield* prepare(request)
            const { buildDuration, stopped } = yield* buildForTesting(
              request,
              artifacts,
              target,
              yield* Deferred.make<'cancelled' | 'interrupted'>(),
            )
            if (stopped !== null) {
              return stopped
            }
            const { log, errors, selected } = yield* enumerateTests(request, artifacts, target)
            return TestsListed.make({ buildDuration, identifiers: selected, errors, log })
          }),
        ).pipe(
          Effect.provideContext(services),
          Effect.catchTags({ PlatformError: Effect.die, SchemaError: Effect.die }),
        ),
      run: (request, stop) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const { project, artifacts, target } = yield* prepare(request)
            const bundle = `${artifacts}/test.xcresult`
            const testLog = `${artifacts}/test.log`
            const attachments = `${artifacts}/attachments`
            const timingsFile = `${project}/timings/${request.folder}.json`
            const [own] = request.destinations
            const stopRequested = yield* Deferred.make<Effect.Success<typeof stop>>()
            yield* stop.pipe(
              Effect.flatMap(ending => Deferred.succeed(stopRequested, ending)),
              Effect.forkScoped,
            )

            const { buildDuration, stopped: buildStopped } = yield* buildForTesting(
              request,
              artifacts,
              target,
              stopRequested,
            )
            if (buildStopped !== null) {
              return Stream.make(buildStopped)
            }

            const timings = (yield* fileSystem.exists(timingsFile))
              ? yield* decodeTimings(yield* fileSystem.readFileString(timingsFile))
              : {}
            const listsTests =
              request.filters.length > 0
              || request.destinations.length > 1
              || request.enumerateTests === true
            const listing = listsTests ? yield* enumerateTests(request, artifacts, target) : null
            if (listing !== null && (listing.errors.length > 0 || listing.selected.length === 0)) {
              return Stream.make(
                RunnerStopped.make({
                  ending: 'tested',
                  buildDuration,
                  testDuration: Duration.zero,
                  tests: [],
                  snapshots: [],
                  coverage: null,
                  errors: listing.errors,
                  log: listing.log,
                }),
              )
            }
            const plan =
              listing === null
              || (request.filters.length === 0 && request.destinations.length === 1)
                ? [{ destination: own, only: [] }]
                : splitIntoShards(listing.selected, request.destinations.length, timings).map(
                    (only, index) => ({
                      destination: request.destinations[index],
                      only,
                    }),
                  )
            const workers = yield* Effect.forEach(
              plan,
              ({ destination, only }, index) =>
                Effect.gen(function* () {
                  const suffix = plan.length === 1 ? '' : `-${index + 1}`
                  const stream = `${artifacts}/test-stream${suffix}.json`
                  const workerBundle = `${artifacts}/test${suffix}.xcresult`
                  const log = `${artifacts}/test${suffix}.log`
                  yield* fileSystem.writeFileString(stream, '').pipe(
                    Effect.mapError(
                      error =>
                        new ArtifactNotWritten({
                          file: stream,
                          reason: explainPlatformError(error),
                        }),
                    ),
                  )
                  const xcodebuild = yield* startXcodebuild({
                    arguments: [
                      'test-without-building',
                      ...target(destination),
                      ...(request.rerun === null
                        ? []
                        : Match.valueTags(request.rerun, {
                            RetryOnFailure: ({ retries }) => [
                              '-retry-tests-on-failure',
                              '-test-iterations',
                              `${retries + 1}`,
                            ],
                            RepeatUntilFailure: ({ runs }) => [
                              '-run-tests-until-failure',
                              '-test-iterations',
                              `${runs}`,
                            ],
                          })),
                      ...only.map(identifier => `-only-testing:${identifier}`),
                      '-collect-test-diagnostics',
                      'never',
                      '-resultStreamPath',
                      stream,
                      '-resultBundlePath',
                      workerBundle,
                    ],
                    directory: request.directory,
                    log,
                    testEnvironment:
                      request.updateSnapshots || onCi
                        ? {
                            ...request.testEnvironment,
                            [SNAPSHOT_RECORD_MODE]: request.updateSnapshots ? 'failed' : 'never',
                          }
                        : request.testEnvironment,
                  })
                  const interrupting = yield* Deferred.await(stopRequested).pipe(
                    Effect.andThen(xcodebuild.interrupt),
                    Effect.forkScoped,
                  )
                  const exited = yield* Deferred.make<void>()
                  const exit = yield* Effect.timed(xcodebuild.exitStatus).pipe(
                    Effect.ensuring(Deferred.succeed(exited, undefined)),
                    Effect.forkScoped,
                  )
                  return { destination, stream, workerBundle, log, interrupting, exited, exit }
                }),
              { concurrency: 1 },
            )

            const stopped = Effect.gen(function* () {
              const ended = yield* Effect.forEach(
                workers,
                worker =>
                  Fiber.join(worker.exit).pipe(
                    Effect.tap(Fiber.interrupt(worker.interrupting)),
                    Effect.map(([duration, status]) => ({ ...worker, duration, status })),
                  ),
                { concurrency: 'unbounded' },
              )
              if (ended.length > 1) {
                yield* spawner.string(
                  ChildProcess.make('xcrun', [
                    'xcresulttool',
                    'merge',
                    ...ended.map(({ workerBundle }) => workerBundle),
                    '--output-path',
                    bundle,
                  ]),
                )
                const logs = yield* Effect.forEach(
                  ended,
                  ({ destination, log }, index) =>
                    Effect.map(
                      fileSystem.readFileString(log),
                      text => `==== worker ${index + 1}: ${destination.label}\n${text}`,
                    ),
                  { concurrency: 1 },
                )
                yield* fileSystem.writeFileString(testLog, logs.join('\n')).pipe(
                  Effect.mapError(
                    error =>
                      new ArtifactNotWritten({
                        file: testLog,
                        reason: explainPlatformError(error),
                      }),
                  ),
                )
              }
              const resultsRead = yield* runXcodeTool(
                ['xcresulttool', 'get', 'test-results'],
                ['tests', '--path', bundle, '--schema-version', schemaVersion],
              )
              const { results, resultsError } =
                typeof resultsRead === 'string'
                  ? { results: yield* decodeTestResults(resultsRead), resultsError: [] }
                  : { results: [], resultsError: [resultsRead] }

              const { tests, exportError } = results.some(test => test.status === 'failed')
                ? yield* spawner
                    .string(
                      ChildProcess.make('xcrun', [
                        'xcresulttool',
                        'export',
                        'attachments',
                        '--path',
                        bundle,
                        '--output-path',
                        attachments,
                      ]),
                    )
                    .pipe(
                      Effect.andThen(fileSystem.readFileString(`${attachments}/manifest.json`)),
                      Effect.flatMap(decodeAttachmentsManifest),
                      Effect.map(manifest => ({
                        tests: attachExportedFiles(results, manifest, attachments),
                        exportError: [],
                      })),
                      Effect.catch(error =>
                        Effect.succeed({
                          tests: results,
                          exportError: [
                            Issue.make({
                              message: `cannot export the attachments of the failed tests: ${error.message}`,
                              location: null,
                            }),
                          ],
                        }),
                      ),
                    )
                : { tests: results, exportError: [] }
              const coverage = request.coverage
                ? yield* runXcodeTool(['xccov', 'view'], ['--report', '--json', bundle]).pipe(
                    Effect.flatMap(read =>
                      Effect.gen(function* () {
                        return typeof read === 'string'
                          ? yield* decodeCoverageReport(read)
                          : yield* Effect.fail(read)
                      }),
                    ),
                    Effect.map(({ targets }) => ({
                      targets: targets.map(measured =>
                        TargetCoverage.make({ ...measured, name: measured.name.split('.')[0] }),
                      ),
                      coverageError: [],
                    })),
                    Effect.catch(error =>
                      Effect.succeed({
                        targets: null,
                        coverageError: [
                          Issue.make({
                            message: `cannot read the line coverage of the tests: ${error.message}`,
                            location: null,
                          }),
                        ],
                      }),
                    ),
                  )
                : { targets: null, coverageError: [] }
              const exitErrors = yield* Effect.forEach(
                ended,
                ({ status, log }) =>
                  Effect.map(fileSystem.readFileString(log), text =>
                    explainTestRunExit(status, tests, text),
                  ),
                { concurrency: 1 },
              )
              const measured = tests.filter(
                test => test.status === 'passed' || test.status === 'failed',
              )
              const timingsText = yield* encodeTimings({
                ...timings,
                ...Object.fromEntries(
                  measured.map(test => [test.id.toString(), Duration.toMillis(test.duration)]),
                ),
              })
              yield* fileSystem.makeDirectory(`${project}/timings`, { recursive: true }).pipe(
                Effect.andThen(writeFileWhole(fileSystem, path, timingsFile, timingsText)),
                Effect.mapError(
                  error =>
                    new ArtifactNotWritten({
                      file: timingsFile,
                      reason: explainPlatformError(error),
                    }),
                ),
              )

              const stoppedEarly = yield* Deferred.isDone(stopRequested)
              return RunnerStopped.make({
                ending: stoppedEarly ? yield* Deferred.await(stopRequested) : 'tested',
                buildDuration,
                testDuration: ended.map(({ duration }) => duration).reduce(Duration.max),
                tests: tests
                  .map(settleRecordedSnapshot)
                  .map(test => (stoppedEarly ? skipTestKilledByStop(test) : test)),
                snapshots: tests.flatMap(test =>
                  test.issues.flatMap(issue => {
                    const change = readSnapshotChange(issue.message)
                    return change === null
                      ? []
                      : [
                          Snapshot.make({
                            test: test.id,
                            change,
                            file: readSnapshotFile(issue.message),
                          }),
                        ]
                  }),
                ),
                coverage: coverage.targets,
                errors: [
                  ...resultsError,
                  ...exportError,
                  ...coverage.coverageError,
                  ...exitErrors.flat(),
                ],
                log: testLog,
              })
            })

            const discovered =
              listing === null
                ? Stream.empty
                : Stream.make(
                    TestsDiscovered.make({ run: request.name, identifiers: listing.selected }),
                  )

            return discovered.pipe(
              Stream.concat(
                Stream.mergeAll(
                  workers.map(({ stream, exited }) =>
                    followTestAttempts(stream, exited, stopRequested),
                  ),
                  { concurrency: 'unbounded' },
                ),
              ),
              Stream.concat(Stream.fromEffect(stopped)),
            )
          }),
        ).pipe(
          Stream.provideContext(services),
          Stream.catchTags({ PlatformError: Stream.die, SchemaError: Stream.die }),
        ),
    })
  }),
)

export default XcodebuildTestRunner
