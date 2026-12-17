import { styleText } from 'node:util'
import type TestResult from '@xct/domain/entities/TestResult'

/** The counts of tests as vitest writes them, the zero ones left out: `1 failed | 8 passed | 1 flaky | 2 skipped (11)`. */
export default function formatCounts(tests: ReadonlyArray<TestResult>): string {
  const count = (status: TestResult['status']) =>
    tests.filter(test => test.status === status).length
  const flaky = tests.filter(test => test.isFlaky).length

  return `${[
    ...(count('failed') > 0 ? [styleText('red', `${count('failed')} failed`)] : []),
    ...(count('passed') > 0 || tests.length === 0
      ? [styleText('green', `${count('passed')} passed`)]
      : []),
    ...(flaky > 0 ? [styleText('yellow', `${flaky} flaky`)] : []),
    ...(count('expectedFailure') > 0
      ? [styleText('yellow', `${count('expectedFailure')} expected fail`)]
      : []),
    ...(count('skipped') > 0 ? [styleText('yellow', `${count('skipped')} skipped`)] : []),
  ].join(styleText('dim', ' | '))} ${styleText('dim', `(${tests.length})`)}`
}
