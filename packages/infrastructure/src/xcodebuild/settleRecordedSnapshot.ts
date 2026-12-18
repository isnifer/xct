import TestResult from '@xct/domain/entities/TestResult'
import isRecordedSnapshot from '#infrastructure/xcodebuild/isRecordedSnapshot'

/**
 * swift-snapshot-testing fails a test that records a snapshot; like vitest, a test whose every failure is a snapshot
 * the library recorded passed.
 */
export default function settleRecordedSnapshot(test: TestResult): TestResult {
  return test.status === 'failed' && test.issues.every(issue => isRecordedSnapshot(issue.message))
    ? TestResult.make({ ...test, status: 'passed', issues: [] })
    : test
}
