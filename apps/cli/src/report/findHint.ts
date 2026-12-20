/** What to do about a failure xct recognises, by a text its message contains, written for whoever reads the report, an agent included. */
const KNOWN_FAILURES: ReadonlyArray<{ readonly text: string; readonly hint: string }> = [
  {
    text: 'exceeded execution time allowance',
    hint: 'The test ran longer than its execution time allowance. Make it faster, or raise the allowance in the test plan or with "-default-test-execution-time-allowance", "<seconds>" in the run\'s xcodebuildArgs.',
  },
  {
    text: '-34018',
    hint: 'The Keychain refused for a missing entitlement (errSecMissingEntitlement). Tests without a host app have no Keychain entitlement on a simulator: give the test target a host app, or test that code on the Mac.',
  },
  {
    text: 'does not match reference.',
    hint: 'If the change is intended, run xct -u to rewrite the reference; otherwise fix the code the snapshot shows.',
  },
  {
    text: 'New snapshot was not recorded because recording is disabled',
    hint: 'CI writes no snapshots. Run the test with xct on a developer Mac to record the reference, and commit it.',
  },
  {
    text: 'The test runner exited with code',
    hint: "XCTest restarted the test runner, and the failure may show on a test other than the one that ran: the log shows the last test that started. In a Swift Testing UI test, wait with await, never block the main actor for 30 s or more (sleep, a synchronous wait), and end the app in a TestScoping trait as the test ends, not in the suite's deinit.",
  },
  {
    text: 'Unable to find a device matching the provided destination specifier',
    hint: 'xcodebuild cannot see the device. Run xct doctor; a physical device must be paired, unlocked and reachable.',
  },
]

export default function findHint(message: string): string | null {
  return KNOWN_FAILURES.find(({ text }) => message.includes(text))?.hint ?? null
}
