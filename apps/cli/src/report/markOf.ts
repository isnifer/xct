import { styleText } from 'node:util'
import type TestStatus from '@xct/domain/value-objects/TestStatus'

/** `✓` passed, `×` failed, `↓` skipped; a test that failed as it says it will passed, as vitest counts it. */
export default function markOf(
  status: TestStatus | 'noTests' | 'cancelled' | 'interrupted' | 'buildFailed',
): string {
  return {
    passed: styleText('green', '✓'),
    expectedFailure: styleText('green', '✓'),
    failed: styleText('red', '×'),
    buildFailed: styleText('red', '×'),
    skipped: styleText('yellow', '↓'),
    noTests: styleText('yellow', '↓'),
    cancelled: styleText('yellow', '↓'),
    interrupted: styleText('yellow', '↓'),
  }[status]
}
