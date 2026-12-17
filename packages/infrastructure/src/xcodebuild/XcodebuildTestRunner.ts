import TestRunner from '@xct/application/ports/TestRunner'
import RunnerStopped from '@xct/application/responses/RunnerStopped'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import followFile from '#infrastructure/followFile'
import decodeResultStream from '#infrastructure/xcodebuild/decodeResultStream'
import startXcodebuild from '#infrastructure/xcodebuild/startXcodebuild'
import XcodebuildProject from '#infrastructure/xcodebuild/XcodebuildProject'
import TestResults from '#infrastructure/xcresult/TestResults'

/** The first schema version of `xcresulttool get test-results` with the source location of a failure. */
const XCRESULT_SCHEMA_VERSION = '0.3.0'

const decodeTestResults = Schema.decodeEffect(Schema.fromJsonString(TestResults))

/**
 * Runs a scheme's tests with `xcodebuild test`: each attempt as the result stream reports it, then the results the
 * result bundle holds once xcodebuild exits.
 */
const XcodebuildTestRunner = Layer.effect(
  TestRunner,
  Effect.gen(function* () {
    const project = yield* XcodebuildProject
    const fileSystem = yield* FileSystem.FileSystem
    const spawner = yield* ChildProcessSpawner
    const services = yield* Effect.context<FileSystem.FileSystem | ChildProcessSpawner>()

    return TestRunner.of({
      run: request =>
        Stream.unwrap(
          Effect.gen(function* () {
            const artifacts = `${project.artifacts}/${request.name}`
            const stream = `${artifacts}/test-stream.json`
            const bundle = `${artifacts}/test.xcresult`
            yield* fileSystem.makeDirectory(artifacts, { recursive: true })
            yield* fileSystem.remove(bundle, { recursive: true, force: true })
            yield* fileSystem.writeFileString(stream, '')

            const xcodebuild = yield* startXcodebuild({
              arguments: [
                'test',
                '-scheme',
                request.scheme,
                '-destination',
                request.destination,
                '-derivedDataPath',
                `${project.artifacts}/DerivedData`,
                '-collect-test-diagnostics',
                'never',
                '-resultStreamPath',
                stream,
                '-resultBundlePath',
                bundle,
              ],
              directory: project.directory,
              log: `${artifacts}/test.log`,
              testEnvironment: {},
            })
            const exited = yield* Deferred.make<void>()
            const exit = yield* Effect.timed(xcodebuild.exitCode).pipe(
              Effect.ensuring(Deferred.succeed(exited, undefined)),
              Effect.forkScoped,
            )

            const stopped = Effect.gen(function* () {
              const [testDuration] = yield* Fiber.join(exit)
              const tests = yield* decodeTestResults(
                yield* spawner.string(
                  ChildProcess.make('xcrun', [
                    'xcresulttool',
                    'get',
                    'test-results',
                    'tests',
                    '--path',
                    bundle,
                    '--schema-version',
                    XCRESULT_SCHEMA_VERSION,
                  ]),
                ),
              )

              return RunnerStopped.make({
                ending: 'tested',
                buildDuration: Duration.zero,
                testDuration,
                tests,
                errors: [],
              })
            })

            return decodeResultStream(followFile(stream, exited)).pipe(
              Stream.filter(Schema.is(TestAttempt)),
              Stream.concat(Stream.fromEffect(stopped)),
            )
          }),
        ).pipe(Stream.provideContext(services), Stream.orDie),
    })
  }),
)

export default XcodebuildTestRunner
