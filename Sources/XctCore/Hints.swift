/// What to do about a failure xct recognises, written for whoever reads the report, an agent included.
enum Hints {
  /// A failure message containing the text gets the hint.
  static let known: [(text: String, hint: String)] = [
    (
      "exceeded execution time allowance",
      "The test ran longer than its execution time allowance. Make it faster, or raise the allowance in the test plan or with \"-default-test-execution-time-allowance\", \"<seconds>\" in the run's xcodebuildArgs."
    ),
    (
      "-34018",
      "The Keychain refused for a missing entitlement (errSecMissingEntitlement). Tests without a host app have no Keychain entitlement on a simulator: give the test target a host app, or test that code on the Mac."
    ),
    (
      "does not match reference.",
      "If the change is intended, run xct -u to rewrite the reference; otherwise fix the code the snapshot shows."
    ),
    (
      "New snapshot was not recorded because recording is disabled",
      "CI writes no snapshots. Run the test with xct on a developer Mac to record the reference, and commit it."
    ),
    (
      "The test runner exited with code",
      "XCTest restarted the test runner, and the failure may show on a test other than the one that ran: the log shows the last test that started. In a Swift Testing UI test, wait with await, never block the main actor for 30 s or more (sleep, a synchronous wait), and end the app in a TestScoping trait as the test ends, not in the suite's deinit."
    ),
    (
      "Unable to find a device matching the provided destination specifier",
      "xcodebuild cannot see the device. Run xct doctor; a physical device must be paired, unlocked and reachable."
    ),
  ]

  static func hint(for message: String) -> String? { known.first { message.contains($0.text) }?.hint }

  static func annotate(_ issue: Issue) -> Issue {
    var annotated = issue
    annotated.hint = issue.hint ?? hint(for: issue.message)
    return annotated
  }
}
