import { describe, expect, it } from '@effect/vitest'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import { ExitCode } from 'effect/process/ChildProcessSpawner'
import explainTestRunExit from './explainTestRunExit'

const BOOTSTRAP = 'Early unexpected exit, operation never finished bootstrapping'
const failed = TestResult.make({
  id: TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testFailsOnPurpose()'),
  status: 'failed',
  duration: Duration.millis(5),
  issues: [Issue.make({ message: 'XCTAssertEqual failed', location: null })],
  failedAttempts: 0,
  attachments: [],
})

describe(explainTestRunExit, () => {
  it.each([
    {
      case: 'a run that exited with 0',
      exitStatus: { _tag: 'Exited', code: ExitCode(0) },
      tests: [],
    },
    { case: 'a failed test', exitStatus: { _tag: 'Exited', code: ExitCode(65) }, tests: [failed] },
  ] as const)('needs no reason for $case', ({ exitStatus, tests }) => {
    expect(
      explainTestRunExit(exitStatus, tests, `Testing failed:\n\t${BOOTSTRAP}\n`),
    ).toStrictEqual([])
  })

  it('gives what testing failed for when no test failed', () => {
    expect(
      explainTestRunExit(
        { _tag: 'Exited', code: ExitCode(65) },
        [],
        `Testing failed:\n\t${BOOTSTRAP}\n`,
      ),
    ).toStrictEqual([Issue.make({ message: BOOTSTRAP, location: null })])
  })

  it.each([
    { exitStatus: { _tag: 'Exited', code: ExitCode(70) }, message: 'xcodebuild exited with 70' },
    {
      exitStatus: { _tag: 'Signaled', signal: 'SIGKILL' },
      message: 'xcodebuild was stopped by SIGKILL',
    },
  ] as const)(
    'says how xcodebuild ended when its log names no reason: $message',
    ({ exitStatus, message }) => {
      expect(explainTestRunExit(exitStatus, [], '** TEST FAILED **\n')).toStrictEqual([
        Issue.make({ message, location: null }),
      ])
    },
  )
})
