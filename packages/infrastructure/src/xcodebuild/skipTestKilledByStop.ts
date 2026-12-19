import TestResult from '@xct/domain/entities/TestResult'

/** What xcodebuild says of the test a stop ends: killed by SIGINT, by the SIGKILL that follows it, or cancelled by xcodebuild itself. */
const STOPPED = new Set([
  'Test crashed with signal int.',
  'Test crashed with signal kill.',
  'Testing was canceled',
])

/**
 * A stop ends the test that runs; like vitest, which skips the tests a cancelled run does not finish, that test is
 * skipped.
 */
export default function skipTestKilledByStop(test: TestResult): TestResult {
  return test.status === 'failed' && test.issues.every(issue => STOPPED.has(issue.message))
    ? TestResult.make({ ...test, status: 'skipped', issues: [] })
    : test
}
