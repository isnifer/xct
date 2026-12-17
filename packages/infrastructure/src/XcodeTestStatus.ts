import type TestStatus from '@xct/domain/value-objects/TestStatus'

/** The words Xcode gives a test's status in: `Success` and `Failure` in the result stream, `Passed` and `Failed` in a result bundle. */
const XcodeTestStatus = {
  'Success': 'passed',
  'Passed': 'passed',
  'Failure': 'failed',
  'Failed': 'failed',
  'Expected Failure': 'expectedFailure',
  'Skipped': 'skipped',
} as const satisfies Record<string, TestStatus>

export default XcodeTestStatus
