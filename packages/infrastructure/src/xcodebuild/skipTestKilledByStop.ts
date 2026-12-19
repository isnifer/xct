import TestResult from '@xct/domain/entities/TestResult'

const KILLED_BY_SIGINT = 'Test crashed with signal int.'

/**
 * A stop sends SIGINT to the tests, which kills the test that runs; like vitest, which skips the tests a cancelled run
 * does not finish, that test is skipped.
 */
export default function skipTestKilledByStop(test: TestResult): TestResult {
  return test.status === 'failed' && test.issues.every(issue => issue.message === KILLED_BY_SIGINT)
    ? TestResult.make({ ...test, status: 'skipped', issues: [] })
    : test
}
