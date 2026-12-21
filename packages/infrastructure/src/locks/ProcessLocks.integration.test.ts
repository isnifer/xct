import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Stream from 'effect/Stream'
import bunProcessLocks from './bunProcessLocks'
import ProcessLocks from './ProcessLocks'

const isOff = Bun.env.XCT_INTEGRATION === undefined

const inTemporaryDirectory = <A, E, R>(use: (directory: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const directory = yield* fileSystem.makeTempDirectoryScoped()
    return yield* use(directory).pipe(Effect.provide(bunProcessLocks(directory)))
  })

layer(BunServices.layer, { excludeTestServices: true })('ProcessLocks', it => {
  it.effect.skipIf(isOff)(
    'takes a lock again that this process holds, never one another process holds',
    () =>
      inTemporaryDirectory(directory =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const spawner = yield* ChildProcessSpawner
          const locks = yield* ProcessLocks
          yield* fileSystem.makeDirectory(`${directory}/locks`)
          yield* fileSystem.writeFileString(
            `${directory}/hold.ts`,
            [
              "import { dlopen, FFIType } from 'bun:ffi'",
              "import { openSync } from 'node:fs'",
              "const libc = dlopen('/usr/lib/libSystem.B.dylib', { flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 } })",
              `libc.symbols.flock(openSync('${directory}/locks/simulator-B.lock', 'a+'), 6)`,
              "console.log('held')",
              'await Bun.sleep(60_000)',
            ].join('\n'),
          )
          const holder = yield* spawner.spawn(ChildProcess.make('bun', [`${directory}/hold.ts`]))
          yield* Stream.runHead(Stream.splitLines(Stream.decodeText(holder.stdout)))

          expect([
            yield* locks.acquire('simulator A'),
            yield* locks.acquire('simulator A'),
            yield* locks.holds('simulator A'),
            yield* locks.acquire('simulator B'),
            yield* locks.holds('simulator B'),
          ]).toStrictEqual([true, true, true, false, false])
        }),
      ),
  )

  it.effect.skipIf(isOff)(
    'says a lock is held elsewhere only while another process holds it, and leaves it free',
    () =>
      inTemporaryDirectory(directory =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem
          const spawner = yield* ChildProcessSpawner
          const locks = yield* ProcessLocks
          yield* fileSystem.makeDirectory(`${directory}/locks`)
          yield* fileSystem.writeFileString(`${directory}/locks/simulator-C.lock`, '')
          yield* fileSystem.writeFileString(
            `${directory}/hold.ts`,
            [
              "import { dlopen, FFIType } from 'bun:ffi'",
              "import { openSync } from 'node:fs'",
              "const libc = dlopen('/usr/lib/libSystem.B.dylib', { flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 } })",
              `libc.symbols.flock(openSync('${directory}/locks/simulator-B.lock', 'a+'), 6)`,
              "console.log('held')",
              'await Bun.sleep(60_000)',
            ].join('\n'),
          )
          const holder = yield* spawner.spawn(ChildProcess.make('bun', [`${directory}/hold.ts`]))
          yield* Stream.runHead(Stream.splitLines(Stream.decodeText(holder.stdout)))
          yield* locks.acquire('simulator A')

          expect([
            yield* locks.isHeldElsewhere('simulator A'),
            yield* locks.isHeldElsewhere('simulator B'),
            yield* locks.isHeldElsewhere('simulator C'),
            yield* locks.isHeldElsewhere('simulator D'),
            yield* locks.acquire('simulator C'),
          ]).toStrictEqual([false, true, false, false, true])
        }),
      ),
  )

  it.effect.skipIf(isOff)(
    'says a simulator marked taken was left behind until it is unmarked',
    () =>
      inTemporaryDirectory(() =>
        Effect.gen(function* () {
          const locks = yield* ProcessLocks
          const before = yield* locks.isLeftBehind('A1')
          yield* locks.markTaken('A1')
          const marked = yield* locks.isLeftBehind('A1')
          yield* locks.unmarkTaken('A1')

          expect([before, marked, yield* locks.isLeftBehind('A1')]).toStrictEqual([
            false,
            true,
            false,
          ])
        }),
      ),
  )
})
