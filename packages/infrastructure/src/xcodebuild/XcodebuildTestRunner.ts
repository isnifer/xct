import TestRunner from '@xct/application/ports/TestRunner'
import RunnerStopped from '@xct/application/responses/RunnerStopped'
import Issue from '@xct/domain/value-objects/Issue'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Schema from 'effect/Schema'
import * as SemVer from 'effect/SemVer'
import * as Stream from 'effect/Stream'
import explainTestRunExit from '#infrastructure/xcodebuild/explainTestRunExit'
import findLogErrors from '#infrastructure/xcodebuild/findLogErrors'
import followTestAttempts from '#infrastructure/xcodebuild/followTestAttempts'
import projectArtifactsFolder from '#infrastructure/xcodebuild/projectArtifactsFolder'
import startXcodebuild from '#infrastructure/xcodebuild/startXcodebuild'
import XcodebuildArtifacts from '#infrastructure/xcodebuild/XcodebuildArtifacts'
import attachExportedFiles from '#infrastructure/xcresult/attachExportedFiles'
import AttachmentsManifest from '#infrastructure/xcresult/AttachmentsManifest'
import BuildErrors from '#infrastructure/xcresult/BuildErrors'
import TestResults from '#infrastructure/xcresult/TestResults'
import XcresultSchemaVersion from '#infrastructure/xcresult/XcresultSchemaVersion'

/** The error a result bundle holds for a build that failed before the compiler ran, such as a missing scheme. */
const isExitCodeOnly = (issue: Issue) =>
  issue.message.startsWith('xcodebuild encountered an error (')

const decodeBuildErrors = Schema.decodeEffect(Schema.fromJsonString(BuildErrors))
const decodeSchemaVersion = Schema.decodeEffect(XcresultSchemaVersion)
const decodeAttachmentsManifest = Schema.decodeEffect(Schema.fromJsonString(AttachmentsManifest))
const decodeTestResults = Schema.decodeEffect(Schema.fromJsonString(TestResults))

/**
 * Builds a scheme for testing, then runs its tests without building: each attempt as the result stream reports it,
 * then the results the result bundle holds once xcodebuild exits. A failed build stops with the errors of its bundle; a
 * stop interrupts xcodebuild like Ctrl-C and still gives the results of the tests that ran.
 */
const XcodebuildTestRunner = Layer.effect(
  TestRunner,
  Effect.gen(function* () {
    const artifactsRoot = yield* XcodebuildArtifacts
    const fileSystem = yield* FileSystem.FileSystem
    const spawner = yield* ChildProcessSpawner
    const services = yield* Effect.context<FileSystem.FileSystem | ChildProcessSpawner>()
    const schemaVersion = yield* spawner
      .string(ChildProcess.make('xcrun', ['xcresulttool', 'help', 'get', 'test-results', 'tests']))
      .pipe(Effect.flatMap(decodeSchemaVersion), Effect.map(SemVer.format), Effect.orDie)

    return TestRunner.of({
      run: (request, stop) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const project = `${artifactsRoot.directory}/${projectArtifactsFolder(request.root)}`
            const artifacts = `${project}/${request.folder}${request.iteration === null ? '' : `-iteration-${request.iteration}`}`
            const buildBundle = `${artifacts}/build.xcresult`
            const buildLog = `${artifacts}/build.log`
            const stream = `${artifacts}/test-stream.json`
            const bundle = `${artifacts}/test.xcresult`
            const testLog = `${artifacts}/test.log`
            const attachments = `${artifacts}/attachments`
            const target = [
              ...(request.container === null
                ? []
                : Match.valueTags(request.container, {
                    Project: ({ path }) => ['-project', path],
                    Workspace: ({ path }) => ['-workspace', path],
                  })),
              '-scheme',
              request.scheme,
              '-destination',
              request.destination,
              '-derivedDataPath',
              `${project}/DerivedData`,
              ...request.xcodebuildArgs,
            ]
            yield* fileSystem.remove(artifacts, { recursive: true, force: true })
            yield* fileSystem.makeDirectory(artifacts, { recursive: true })
            yield* fileSystem.writeFileString(stream, '')
            const stopRequested = yield* Deferred.make<void>()
            yield* stop.pipe(
              Effect.andThen(Deferred.succeed(stopRequested, undefined)),
              Effect.forkScoped,
            )

            const build = yield* startXcodebuild({
              arguments: ['build-for-testing', ...target, '-resultBundlePath', buildBundle],
              directory: request.directory,
              log: buildLog,
              testEnvironment: {},
            })
            const interruptingBuild = yield* Deferred.await(stopRequested).pipe(
              Effect.andThen(build.interrupt),
              Effect.forkScoped,
            )
            const [buildDuration, buildStatus] = yield* Effect.timed(build.exitStatus)
            yield* Fiber.interrupt(interruptingBuild)
            if (yield* Deferred.isDone(stopRequested)) {
              return Stream.make(
                RunnerStopped.make({
                  ending: 'interrupted',
                  buildDuration,
                  testDuration: Duration.zero,
                  tests: [],
                  errors: [],
                }),
              )
            }
            if (
              Match.valueTags(buildStatus, {
                Exited: ({ code }) => code !== 0,
                Signaled: () => true,
              })
            ) {
              const bundleErrors = yield* decodeBuildErrors(
                yield* spawner.string(
                  ChildProcess.make('xcrun', [
                    'xcresulttool',
                    'get',
                    'build-results',
                    '--path',
                    buildBundle,
                  ]),
                ),
              )
              const logErrors = findLogErrors(yield* fileSystem.readFileString(buildLog))
              return Stream.make(
                RunnerStopped.make({
                  ending: 'buildFailed',
                  buildDuration,
                  testDuration: Duration.zero,
                  tests: [],
                  errors:
                    logErrors.length > 0
                      ? [...bundleErrors.filter(issue => !isExitCodeOnly(issue)), ...logErrors]
                      : bundleErrors,
                }),
              )
            }

            const xcodebuild = yield* startXcodebuild({
              arguments: [
                'test-without-building',
                ...target,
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
                '-collect-test-diagnostics',
                'never',
                '-resultStreamPath',
                stream,
                '-resultBundlePath',
                bundle,
              ],
              directory: request.directory,
              log: testLog,
              testEnvironment: request.testEnvironment,
            })
            const interruptingTests = yield* Deferred.await(stopRequested).pipe(
              Effect.andThen(xcodebuild.interrupt),
              Effect.forkScoped,
            )
            const exited = yield* Deferred.make<void>()
            const exit = yield* Effect.timed(xcodebuild.exitStatus).pipe(
              Effect.ensuring(Deferred.succeed(exited, undefined)),
              Effect.forkScoped,
            )

            const stopped = Effect.gen(function* () {
              const [testDuration, testStatus] = yield* Fiber.join(exit)
              yield* Fiber.interrupt(interruptingTests)
              const results = yield* decodeTestResults(
                yield* spawner.string(
                  ChildProcess.make('xcrun', [
                    'xcresulttool',
                    'get',
                    'test-results',
                    'tests',
                    '--path',
                    bundle,
                    '--schema-version',
                    schemaVersion,
                  ]),
                ),
              )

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

              return RunnerStopped.make({
                ending: (yield* Deferred.isDone(stopRequested)) ? 'interrupted' : 'tested',
                buildDuration,
                testDuration,
                tests,
                errors: [
                  ...exportError,
                  ...explainTestRunExit(
                    testStatus,
                    tests,
                    yield* fileSystem.readFileString(testLog),
                  ),
                ],
              })
            })

            return followTestAttempts(stream, exited).pipe(
              Stream.concat(Stream.fromEffect(stopped)),
            )
          }),
        ).pipe(Stream.provideContext(services), Stream.orDie),
    })
  }),
)

export default XcodebuildTestRunner
