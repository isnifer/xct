import { styleText } from 'node:util'
import type TestAttempt from '@xct/domain/value-objects/TestAttempt'
import formatDuration from './formatDuration'
import markOf from './markOf'

/** A test as it finishes an attempt: its mark, its run as vitest tags a project, its identifier and how long it took. */
export default function formatAttempt(run: string, attempt: TestAttempt): string {
  return ` ${markOf(attempt.status)} ${styleText('dim', `|${run}|`)} ${attempt.id.toString()} ${styleText('dim', formatDuration(attempt.duration))}`
}
