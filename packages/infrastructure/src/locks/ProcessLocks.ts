import { dlopen, FFIType } from 'bun:ffi'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'

const O_RDWR = 2
/** `LOCK_EX | LOCK_NB` of `sys/file.h`: an exclusive lock, refused at once when another process holds it. */
const LOCK_EXCLUSIVE_AT_ONCE = 6

/**
 * Advisory file locks this process holds until it exits, so two xct processes on one Mac never share a simulator or a
 * build folder: the second takes a copy of its own. The system drops the locks of a process that crashed. A simulator
 * xct tests on is also marked taken until xct shuts it down: one that is booted while marked and unlocked was left by an
 * xct that was killed.
 */
export default class ProcessLocks extends Context.Service<
  ProcessLocks,
  {
    /** Takes the lock named `key`, or says another process holds it; a lock this process holds is taken again. */
    readonly acquire: (key: string) => Effect.Effect<boolean>
    readonly holds: (key: string) => Effect.Effect<boolean>
    /** Another process holds the lock named `key`; closing the file frees the lock this check takes. */
    readonly isHeldElsewhere: (key: string) => Effect.Effect<boolean>
    readonly markTaken: (udid: string) => Effect.Effect<void>
    readonly unmarkTaken: (udid: string) => Effect.Effect<void>
    readonly isLeftBehind: (udid: string) => Effect.Effect<boolean>
  }
>()('@xct/infrastructure/locks/ProcessLocks') {
  /** `directory`: where the lock files and the marks live, `~/Library/Caches/xct` as the Swift xct keeps them. */
  static readonly layer = (directory: string) =>
    Layer.effect(
      ProcessLocks,
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const libc = dlopen('/usr/lib/libSystem.B.dylib', {
          open: { args: [FFIType.cstring, FFIType.i32], returns: FFIType.i32 },
          flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
          close: { args: [FFIType.i32], returns: FFIType.i32 },
        })
        const held = new Set<string>()
        const locks = `${directory}/locks`
        const taken = `${directory}/taken-simulators`

        const fileOf = (key: string) => `${locks}/${key.replaceAll(/[^\p{L}\p{N}]/gu, '-')}.lock`

        return ProcessLocks.of({
          acquire: Effect.fn('ProcessLocks.acquire')(function* (key: string) {
            if (held.has(key)) {
              return true
            }
            const file = fileOf(key)
            yield* fileSystem
              .makeDirectory(locks, { recursive: true })
              .pipe(
                Effect.andThen(fileSystem.writeFile(file, new Uint8Array(), { flag: 'a' })),
                Effect.orDie,
              )
            const descriptor = libc.symbols.open(Buffer.from(`${file}\0`), O_RDWR)
            const locked =
              descriptor >= 0 && libc.symbols.flock(descriptor, LOCK_EXCLUSIVE_AT_ONCE) === 0
            if (locked) {
              held.add(key)
            }
            if (!locked && descriptor >= 0) {
              libc.symbols.close(descriptor)
            }
            return locked
          }),
          holds: key => Effect.sync(() => held.has(key)),
          isHeldElsewhere: key =>
            Effect.sync(() => {
              if (held.has(key)) {
                return false
              }
              const descriptor = libc.symbols.open(Buffer.from(`${fileOf(key)}\0`), O_RDWR)
              if (descriptor < 0) {
                return false
              }
              const heldElsewhere = libc.symbols.flock(descriptor, LOCK_EXCLUSIVE_AT_ONCE) !== 0
              libc.symbols.close(descriptor)
              return heldElsewhere
            }),
          markTaken: udid =>
            fileSystem
              .makeDirectory(taken, { recursive: true })
              .pipe(
                Effect.andThen(fileSystem.writeFile(`${taken}/${udid}`, new Uint8Array())),
                Effect.orDie,
              ),
          unmarkTaken: udid =>
            fileSystem.remove(`${taken}/${udid}`, { force: true }).pipe(Effect.orDie),
          isLeftBehind: udid => fileSystem.exists(`${taken}/${udid}`).pipe(Effect.orDie),
        })
      }),
    )
}
