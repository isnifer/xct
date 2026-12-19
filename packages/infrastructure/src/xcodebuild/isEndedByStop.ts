/** What xcodebuild says of the test a stop ends: killed by SIGINT, by the SIGKILL that follows it, or cancelled by xcodebuild itself. */
const STOPPED = new Set([
  'Test crashed with signal int.',
  'Test crashed with signal kill.',
  'Testing was canceled',
])

/** Whether a test failure is xcodebuild telling a stop ended the test. */
export default function isEndedByStop(failure: string): boolean {
  return STOPPED.has(failure)
}
