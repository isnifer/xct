import ArtifactNotWritten from '@xct/application/errors/ArtifactNotWritten'
import LastFailedTests from '@xct/application/ports/LastFailedTests'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import * as Schema from 'effect/Schema'
import explainPlatformError from '#infrastructure/explainPlatformError'
import writeFileWhole from '#infrastructure/writeFileWhole'
import projectArtifactsFolder from '#infrastructure/xcodebuild/projectArtifactsFolder'
import XcodebuildArtifacts from '#infrastructure/xcodebuild/XcodebuildArtifacts'

const LastFailed = Schema.fromJsonString(Schema.Array(Schema.String))
const decodeLastFailed = Schema.decodeEffect(LastFailed)
const encodeLastFailed = Schema.encodeEffect(LastFailed)

/** A JSON list of the failed tests of each run and device, among the project's artifacts: `last-failed/unit-mac.json`. */
const LastFailedTestsFile = Layer.effect(
  LastFailedTests,
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const artifacts = yield* XcodebuildArtifacts
    const directoryOf = (root: string) =>
      `${artifacts.directory}/${projectArtifactsFolder(root)}/last-failed`

    return LastFailedTests.of({
      read: Effect.fn('LastFailedTestsFile.read')(function* (root, folder) {
        const file = `${directoryOf(root)}/${folder}.json`
        return (yield* fileSystem.exists(file))
          ? yield* decodeLastFailed(yield* fileSystem.readFileString(file))
          : []
      }, Effect.orDie),
      write: Effect.fn('LastFailedTestsFile.write')(function* (root, folder, tests) {
        const directory = directoryOf(root)
        const file = `${directory}/${folder}.json`
        const text = yield* encodeLastFailed(tests).pipe(Effect.orDie)
        yield* fileSystem
          .makeDirectory(directory, { recursive: true })
          .pipe(
            Effect.mapError(
              error =>
                new ArtifactNotWritten({ file: directory, reason: explainPlatformError(error) }),
            ),
          )
        yield* writeFileWhole(fileSystem, path, file, text).pipe(
          Effect.mapError(
            error => new ArtifactNotWritten({ file, reason: explainPlatformError(error) }),
          ),
        )
      }),
    })
  }),
)

export default LastFailedTestsFile
