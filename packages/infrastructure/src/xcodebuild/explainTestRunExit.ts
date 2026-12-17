import type TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import * as Match from 'effect/Match'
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
    Match.valueTags(exitStatus, { Exited: ({ code }) => code === 0, Signaled: () => false })
    || tests.some(test => test.status === 'failed')
  ) {
    return []
  }
  const logErrors = findLogErrors(log)
  if (logErrors.length > 0) {
    return logErrors
  }
  const message = Match.valueTags(exitStatus, {
    Exited: ({ code }) => `xcodebuild exited with ${code}`,
    Signaled: ({ signal }) => `xcodebuild was stopped by ${signal}`,
  })

  return [Issue.make({ message, location: null })]
}
