import Foundation
import Testing
import XCUIAutomation

import UIKit

let failOnPurpose = ProcessInfo.processInfo.environment["APP_FAIL"] != nil

/// muon-tv's base class as a Swift Testing suite: init starts the fake server and launches the app against it, the
/// trait ends the app as the test ends and the isolated deinit stops the server. A test whose cleanup did not run
/// leaves the port bound, so the next init throws.
@MainActor @Suite(.serialized, .endsAppAfterEachTest) final class ServerSuiteTests {
  let server: FakeServer
  let app = XCUIApplication()

  init() throws {
    RunnerLog.append("setup \(Test.current?.name ?? "?")")
    server = try FakeServer()
    app.launchArguments = ["-serverURL", FakeServer.url]
    app.launch()
  }

  isolated deinit {
    server.stop()
    RunnerLog.append("cleanup \(Test.current?.name ?? "?")")
  }

  @Test func signsInAndShowsTheServersGreeting() {
    if app.staticTexts["status"].label == "Signed in" { app.buttons["signInOut"].activate() }
    app.buttons["signInOut"].activate()
    #expect(app.staticTexts["status"].label == "Signed in")
    #expect(app.staticTexts["greeting"].waitForExistence(timeout: 10))
    #expect(app.staticTexts["greeting"].label == FakeServer.body)
    RunnerLog.append("runner \(runnerProcess)")
  }

  @Test func failsAnExpectation() {
    guard failOnPurpose else { return }
    Attachment.record(app.screenshot().image, named: "before the failed expectation")
    #expect(app.staticTexts["count"].label == "5", "nothing added yet")
  }

  @Test func readsAMissingElement() {
    guard failOnPurpose else { return }
    _ = app.buttons["missing"].label
  }

  @Test func throwsFromRequire() throws {
    guard failOnPurpose else { return }
    _ = try #require(Int("not a number"))
  }

  @Test func staysSignedInAfterTheRunnerRelaunch() throws {
    #expect(app.staticTexts["status"].label == "Signed in")
    let signInRunner = try #require(RunnerLog.read().last { $0.hasPrefix("runner ") }?.dropFirst("runner ".count))
    // A failed XCUIAutomation operation relaunches the runner, which reinitializes its globals.
    #expect((signInRunner == runnerProcess) == !failOnPurpose, "runner \(signInRunner) at sign-in, \(runnerProcess) now")
  }

  @Test(.enabled(if: false)) func neverEnabled() {}

  @Test(.enabled { await UIDevice.current.userInterfaceIdiom == .phone }) func onlyOnIPhone() {}

  @Test func skippedTestsRanNoSetupOrCleanup() {
    let log = RunnerLog.read()
    #expect(!log.contains { $0.hasSuffix("neverEnabled()") })
    #if os(tvOS)
      #expect(!log.contains { $0.hasSuffix("onlyOnIPhone()") })
    #endif
  }
}
