import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'

/**
 * Advisory file locks this process holds until it exits, so two xct processes on one Mac never share a simulator, a
 * build folder or a run's folder of logs: the second takes a copy of its own. The system drops the locks of a process
 * that crashed. A simulator xct tests on is also marked taken until xct shuts it down: one that is booted while marked
 * and unlocked was left by an xct that was killed.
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
>()('@xct/infrastructure/locks/ProcessLocks') {}
