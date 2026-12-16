import Foundation
import ObjectiveC
import Testing

// Xcode 27.3 runs the next @MainActor Swift Testing test inside the previous test's UI teardown,
// which spins the main run loop while it waits. A test that holds the main thread there for 30 s
// stalls that teardown: the app exits and the runner aborts. No public API says the teardown is
// over, so this marks the private -[XCUITestAutomationDelegate tearDownSequence] while it runs.
nonisolated(unsafe) private var isPreviousUITeardownRunning = false

private let isTearDownSequenceMarked: Bool = {
  guard
    let delegate = NSClassFromString("XCUITestAutomationDelegate"),
    let method = class_getInstanceMethod(delegate, NSSelectorFromString("tearDownSequence"))
  else { return false }
  typealias TearDownSequence = @convention(c) (AnyObject, Selector) -> Void
  let original = unsafeBitCast(method_getImplementation(method), to: TearDownSequence.self)
  let marked: @convention(block) (AnyObject) -> Void = { automationDelegate in
    isPreviousUITeardownRunning = true
    original(automationDelegate, NSSelectorFromString("tearDownSequence"))
    isPreviousUITeardownRunning = false
  }
  method_setImplementation(method, imp_implementationWithBlock(marked))
  return true
}()

/// Yields the main actor until the previous test's UI teardown has finished.
@MainActor func awaitPreviousUITeardown() async {
  guard isTearDownSequenceMarked else {
    Issue.record("-[XCUITestAutomationDelegate tearDownSequence] is gone: the previous test's UI teardown can't be awaited")
    return
  }
  while isPreviousUITeardownRunning { await Task.yield() }
}
