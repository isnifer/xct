import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import * as BunPath from '@effect/platform-bun/BunPath'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import writeFileWhole from './writeFileWhole'

layer(Layer.mergeAll(BunFileSystem.layer, BunPath.layer))('writeFileWhole', it => {
  it.effect('replaces the file and leaves nothing else next to it', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const directory = yield* fileSystem.makeTempDirectoryScoped()
      const file = `${directory}/timings.json`
      yield* fileSystem.writeFileString(file, '{"a":1,"b":2}')

      yield* writeFileWhole(fileSystem, yield* Path.Path, file, '{"a":3}')

      expect([
        yield* fileSystem.readFileString(file),
        yield* fileSystem.readDirectory(directory),
      ]).toStrictEqual(['{"a":3}', ['timings.json']])
    }),
  )
})
