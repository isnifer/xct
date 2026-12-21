import { styleText } from 'node:util'
import type TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Duration from 'effect/Duration'

/**
 * xcodebuild ends its suites only when the whole run ends, so a long run would show nothing until then: after each
 * attempt, a line with the counts of a run so far when it showed nothing for `quiet` and the counts changed since its
 * last line. A retried test, or each argument of a parameterized one, counts once, by its last attempt. The quiet time
 * of a run starts at its first attempt.
 */
export default function trackProgress(quiet: Duration.Duration) {
  const runs = new Map<
    string,
    { shownAt: number; shown: string | null; finished: Map<string, TestAttempt['status']> }
  >()

  return (run: string, attempt: TestAttempt, now: number): string | null => {
    const state = runs.get(run) ?? { shownAt: now, shown: null, finished: new Map() }
    runs.set(run, state)
    state.finished.set(attempt.id.toString(), attempt.status)
    const failed = [...state.finished.values()].filter(status => status === 'failed').length
    const counts = ` |${run}| ${state.finished.size} test${state.finished.size === 1 ? '' : 's'} done, ${failed} failed`
    if (now - state.shownAt >= Duration.toMillis(quiet) && counts !== state.shown) {
      state.shownAt = now
      state.shown = counts
      return styleText('dim', counts)
    }
    return null
  }
}
