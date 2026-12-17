import type TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import type { ExitStatus } from 'effect/process/ChildProcessSpawner'
import findLogErrors from '#infrastructure/xcodebuild/findLogErrors'

/**
 * Why a test run failed that no failed test explains: the reasons its log gives, or how xcodebuild ended. Nothing when
 * xcodebuild exited with 0 or a test failed.
 */
export default function explainTestRunExit(
  exitStatus: ExitStatus,
  tests: ReadonlyArray<TestResult>,
  log: string,
): ReadonlyArray<Issue> {
  if (
    (exitStatus._tag === 'Exited' && exitStatus.code === 0)
    || tests.some(test => test.status === 'failed')
  ) {
    return []
  }
  const logErrors = findLogErrors(log)
  if (logErrors.length > 0) {
    return logErrors
  }
  const message =
    exitStatus._tag === 'Exited'
      ? `xcodebuild exited with ${exitStatus.code}`
      : `xcodebuild was stopped by ${exitStatus.signal}`

  return [Issue.make({ message, location: null })]
}
