import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import ProcessLocks from './ProcessLocks'

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
  }
}

function parsePid(text: string): number | null {
  const pid = Number.parseInt(text.trim(), 10)
  return Number.isInteger(pid) && pid > 0 ? pid : null
}

/** PID-file `ProcessLocks` over Effect `FileSystem`, working on Node.js without native addons. */
export default function nodeProcessLocks(
  directory: string,
): Layer.Layer<ProcessLocks, never, FileSystem.FileSystem> {
  return Layer.effect(
    ProcessLocks,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const held = new Map<string, string>()
      const locks = `${directory}/locks`
      const taken = `${directory}/taken-simulators`

      const fileOf = (key: string) => `${locks}/${key.replaceAll(/[^\p{L}\p{N}]/gu, '-')}.lock`

      const tryCreateExclusive = (file: string) =>
        fileSystem.writeFileString(file, `${process.pid}\n`, { flag: 'wx' }).pipe(
          Effect.as(true),
          Effect.catch(() => Effect.succeed(false)),
        )

      const readLockPid = (file: string) =>
        fileSystem.readFileString(file).pipe(
          Effect.map(parsePid),
          Effect.catch(() => Effect.succeed(null)),
        )

      yield* Effect.addFinalizer(() =>
        Effect.forEach(
          [...held.values()],
          file => fileSystem.remove(file, { force: true }).pipe(Effect.ignore),
          { concurrency: 'unbounded' },
        ).pipe(
          Effect.andThen(
            Effect.sync(() => {
              held.clear()
            }),
          ),
        ),
      )

      return ProcessLocks.of({
        acquire: Effect.fn('NodeProcessLocks.acquire')(function* (key: string) {
          if (held.has(key)) {
            return true
          }
          yield* fileSystem.makeDirectory(locks, { recursive: true }).pipe(Effect.orDie)
          const file = fileOf(key)
          if (yield* tryCreateExclusive(file)) {
            held.set(key, file)
            return true
          }
          const existingPid = yield* readLockPid(file)
          if (existingPid !== null && isProcessAlive(existingPid)) {
            return false
          }
          yield* fileSystem.remove(file, { force: true }).pipe(Effect.ignore)
          if (yield* tryCreateExclusive(file)) {
            held.set(key, file)
            return true
          }
          return false
        }),
        holds: key => Effect.sync(() => held.has(key)),
        isHeldElsewhere: Effect.fn('NodeProcessLocks.isHeldElsewhere')(function* (key: string) {
          if (held.has(key)) {
            return false
          }
          const existingPid = yield* readLockPid(fileOf(key))
          return existingPid !== null && isProcessAlive(existingPid)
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
