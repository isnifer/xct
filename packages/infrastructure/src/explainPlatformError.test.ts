import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import explainPlatformError from './explainPlatformError'

layer(BunFileSystem.layer)('explainPlatformError', it => {
  it.effect('says what the system said, else what the error says', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const missing = `${yield* fileSystem.makeTempDirectoryScoped()}/missing.log`

      const refusal = yield* Effect.flip(fileSystem.readFileString(missing))

      expect([
        explainPlatformError(refusal),
        explainPlatformError(new Error('Unknown: FileSystem.writeAll (14)')),
      ]).toStrictEqual([
        `ENOENT: no such file or directory, open '${missing}'`,
        'Unknown: FileSystem.writeAll (14)',
      ])
    }),
  )
})
