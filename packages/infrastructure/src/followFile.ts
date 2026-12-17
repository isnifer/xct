import * as Cause from 'effect/Cause'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Option from 'effect/Option'
import * as Stream from 'effect/Stream'
import FollowFilePollInterval from '#infrastructure/FollowFilePollInterval'

const CHUNK_SIZE = 64 * 1024

/**
 * The bytes of a file another process is still writing, as they arrive (`tail -f`): at the end of the file it waits
 * and reads again, until `finished` is done and the file has nothing more to give.
 */
export default function followFile(path: string, finished: Deferred.Deferred<void>) {
  return Stream.unwrap(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const file = yield* fileSystem.open(path)
      const pollInterval = yield* FollowFilePollInterval

      return Stream.fromEffectRepeat(
        Effect.gen(function* () {
          for (;;) {
            const finishedBeforeRead = yield* Deferred.isDone(finished)
            const bytes = yield* file.readAlloc(CHUNK_SIZE)
            if (Option.isSome(bytes)) {
              return bytes.value
            }
            if (finishedBeforeRead) {
              return yield* Cause.done()
            }
            yield* Effect.sleep(pollInterval)
          }
        }),
      )
    }),
  )
}
