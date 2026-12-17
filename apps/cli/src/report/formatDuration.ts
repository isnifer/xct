import * as Duration from 'effect/Duration'

/** `850ms`, `2.35s`, `3m 7s`, as vitest writes a duration. */
export default function formatDuration(duration: Duration.Duration): string {
  const seconds = Duration.toMillis(duration) / 1000
  if (seconds < 1) {
    return `${Math.round(seconds * 1000)}ms`
  }
  if (seconds < 60) {
    return `${seconds.toFixed(2)}s`
  }
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}m ${total % 60}s`
}
