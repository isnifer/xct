import TestResult from '@xct/domain/entities/TestResult'

const RECORDED_SNAPSHOT_MESSAGES = [
  ['does not match reference.', 'A new snapshot was automatically recorded.'],
  ['No reference was found on disk.', 'Automatically recorded snapshot'],
  ['Record mode is on. Automatically recorded snapshot'],
] as const

/**
 * swift-snapshot-testing fails a test that records a snapshot; like vitest, a test whose every failure is a snapshot
 * the library recorded passed.
 */
export default function settleRecordedSnapshot(test: TestResult): TestResult {
  const onlyRecordedSnapshots = test.issues.every(issue =>
    RECORDED_SNAPSHOT_MESSAGES.some(texts => texts.every(text => issue.message.includes(text))),
  )

  return test.status === 'failed' && onlyRecordedSnapshots
    ? TestResult.make({ ...test, status: 'passed', issues: [] })
    : test
}
