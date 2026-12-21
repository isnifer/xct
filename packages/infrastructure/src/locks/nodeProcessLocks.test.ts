import * as BunServices from '@effect/platform-bun/BunServices'
import { describe, expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import nodeProcessLocks from './nodeProcessLocks'
import ProcessLocks from './ProcessLocks'

const withLocks = <A>(
  use: (directory: string) => Effect.Effect<A, never, ProcessLocks | FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'xct-node-locks-' })
    return yield* use(directory).pipe(Effect.provide(nodeProcessLocks(directory)))
  })

describe(nodeProcessLocks, () => {
  layer(BunServices.layer)('acquires, reclaims stale locks and tracks taken simulators', it => {
    it.effect('acquires a free lock and re-acquires a lock already held by this process', () =>
      withLocks(() =>
        Effect.gen(function* () {
          const locks = yield* ProcessLocks
          expect(yield* locks.acquire('sim:1')).toBe(true)
          expect(yield* locks.acquire('sim:1')).toBe(true)
          expect(yield* locks.holds('sim:1')).toBe(true)
          expect(yield* locks.isHeldElsewhere('sim:1')).toBe(false)
        }),
      ),
    )

    it.effect('reclaims a lock left behind by a dead PID', () =>
      withLocks(directory =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const locks = yield* ProcessLocks
          yield* fileSystem
            .makeDirectory(`${directory}/locks`, { recursive: true })
            .pipe(Effect.orDie)
          yield* fileSystem
            .writeFileString(`${directory}/locks/stale.lock`, '99999999\n')
            .pipe(Effect.orDie)
          expect(yield* locks.isHeldElsewhere('stale')).toBe(false)
          expect(yield* locks.acquire('stale')).toBe(true)
        }),
      ),
    )

    it.effect('marks and unmarks taken simulators', () =>
      withLocks(() =>
        Effect.gen(function* () {
          const locks = yield* ProcessLocks
          yield* locks.markTaken('UDID-1')
          expect(yield* locks.isLeftBehind('UDID-1')).toBe(true)
          yield* locks.unmarkTaken('UDID-1')
          expect(yield* locks.isLeftBehind('UDID-1')).toBe(false)
        }),
      ),
    )
  })
})
