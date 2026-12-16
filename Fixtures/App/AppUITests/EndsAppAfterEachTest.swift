import Testing
import XCUIAutomation

/// Ends the app under test as each test ends, before XCTest starts the next one. A suite's deinit is no place for it:
/// Swift Testing releases the suite on the main actor later, and XCTest can run that release nested inside the next
/// test's start, while it waits for the screen recording, where ending the app fails and the runner exits.
struct EndsAppAfterEachTest: SuiteTrait, TestTrait, TestScoping {
  var isRecursive: Bool { true }

  func provideScope(
    for test: Test, testCase: Test.Case?, performing function: @Sendable () async throws -> Void
  ) async throws {
    guard testCase != nil else { return try await function() }
    do {
      try await function()
    } catch {
      await XCUIApplication().terminate()
      throw error
    }
    await XCUIApplication().terminate()
  }
}

extension Trait where Self == EndsAppAfterEachTest {
  static var endsAppAfterEachTest: Self { Self() }
}
