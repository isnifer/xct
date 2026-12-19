import TestResult from '@xct/domain/entities/TestResult'
import isEndedByStop from '#infrastructure/xcodebuild/isEndedByStop'

/**
 * A stop ends the test that runs; like vitest, which skips the tests a cancelled run does not finish, that test is
 * skipped.
 */
export default function skipTestKilledByStop(test: TestResult): TestResult {
  return test.status === 'failed' && test.issues.every(issue => isEndedByStop(issue.message))
    ? TestResult.make({ ...test, status: 'skipped', issues: [] })
    : test
}
