import { styleText } from 'node:util'
import type TestAttempt from '@xct/domain/value-objects/TestAttempt'
import * as Duration from 'effect/Duration'

/**
 * xcodebuild ends its suites only when the whole run ends, so a long run would show nothing until then: after each
 * attempt, a line with the counts of a run so far when it showed nothing for `quiet`. A retried test counts once, by
 * its last attempt. The quiet time of a run starts at its first attempt.
 */
export default function trackProgress(quiet: Duration.Duration) {
  const runs = new Map<string, { shownAt: number; finished: Map<string, TestAttempt['status']> }>()

  return (run: string, attempt: TestAttempt, now: number): string | null => {
    const state = runs.get(run) ?? { shownAt: now, finished: new Map() }
    runs.set(run, state)
    state.finished.set(attempt.id.toString(), attempt.status)
    if (now - state.shownAt < Duration.toMillis(quiet)) {
      return null
    }
    state.shownAt = now
    const failed = [...state.finished.values()].filter(status => status === 'failed').length
    return styleText(
      'dim',
      ` |${run}| ${state.finished.size} test${state.finished.size === 1 ? '' : 's'} done, ${failed} failed`,
    )
  }
}
