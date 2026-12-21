import * as Effect from 'effect/Effect'
import type * as FileSystem from 'effect/FileSystem'
import type * as Path from 'effect/Path'

/** Writes `text` to `file` so that a reader of `file` meanwhile sees its old content or `text`, never a part of `text`. */
export default function writeFileWhole(
  fileSystem: FileSystem.FileSystem,
  path: Path.Path,
  file: string,
  text: string,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const written = yield* fileSystem.makeTempFileScoped({ directory: path.dirname(file) })
      yield* fileSystem.writeFileString(written, text)
      yield* fileSystem.rename(written, file)
    }),
  )
}
