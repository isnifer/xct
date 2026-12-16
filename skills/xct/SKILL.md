---
name: xct
description: Set up xct.config.json for an Apple platform project (Xcode project, workspace or Swift package) and run its XCTest and Swift Testing tests with xct. Use when the user asks to configure xct, to run, filter or watch tests of an iOS, iPadOS, macOS, tvOS, watchOS or visionOS project, or when a project already has xct.config.json.
---

# xct

xct builds a scheme, runs its tests on the devices `xct.config.json` names and prints a short report. Its exit status
is the result: 0 passed, 1 a test failed or none matched, 2 the build failed, 70 a tool failed, 78 bad configuration,
130 interrupted.

## Set up the configuration

1. Check the tool: `xct --version`. Missing: tell the user to install it (see the xct README); do not install it.
2. Find what to test, from the project root:
   - `xcodebuild -list -json` in each directory with an `.xcodeproj`, `.xcworkspace` or `Package.swift`: the schemes.
     A test scheme usually ends in `Tests` or `UITests`; a Swift package tests every target with `<Package>-Package`.
   - The platforms each scheme supports: `SUPPORTED_PLATFORMS` in
     `xcodebuild -showBuildSettings -scheme <scheme> [-project …]`.
3. Find the devices this Mac has:
   - Simulator models and runtimes: `xcrun simctl list devicetypes` and `xcrun simctl list runtimes`.
   - Physical devices: `xcrun devicectl list devices` (the identifier column is the udid).
   Ask the user which devices the tests must run on when the project does not say; never guess a physical device.
4. Write `xct.config.json` at the project root (a user who wants to choose everything runs `xct init` instead, an
   interactive wizard; do not drive it for them):

   ```json
   {
     "$schema": "https://raw.githubusercontent.com/isnifer/xct/master/schema/xct.config.schema.json",
     "macs": { "mac": {} },
     "simulators": {
       "iphone": { "platform": "iOS", "model": "iPhone 17 Pro", "os": "26.2" }
     },
     "physicalDevices": {
       "apple-tv": { "platform": "tvOS", "udid": "<udid>" }
     },
     "runs": [
       { "name": "packages", "package": "Packages", "devices": ["mac"] },
       { "name": "ui", "project": "App.xcodeproj", "scheme": "AppUITests", "devices": ["iphone"] }
     ]
   }
   ```

   - Every device is declared: this Mac under `macs` as `{}`, simulators under `simulators`, physical devices under
     `physicalDevices`; one name, one device. A simulator has `platform`, `model` (the exact device type name from
     `simctl list devicetypes`), optional `os` and `simulator` name. A physical device has `platform` and `udid`.
   - Give a simulator its own `simulator` name when another tool or project uses simulators of the same model: xct
     then never shares one.
   - For UI tests that type text, set `"settings": { "hardwareKeyboard": false }` on the simulator, and on iOS also
     `"passwordAutoFill": false` when the app signs in. For screenshot tests on iOS fix the status bar:
     `"reduceMotion": true` (iOS and tvOS), `"appearance": "light"`, `"contentSize": "large"` and `"statusBar": { "time": "9:41", "dataNetwork": "wifi", "wifiMode": "active", "wifiBars": 3, "batteryState": "charged", "batteryLevel": 100 }`.
   - A run has `name`, `devices`, at most one of `project`, `workspace` or `package` (paths relative to the file),
     an optional `scheme`, optional `xcodebuildArgs` and optional `testEnvironment` (variables the tests see). Put
     every setting the tests need in the file, never in exported environment variables: a mode such as recording
     snapshots is a run of its own with its `testEnvironment`.
   - Names are lower case letters, digits and dashes. The schema rejects any other key.
5. Run `xct doctor` and fix every `×` line until it prints `ready`. A `!` line is a warning: a device no run uses, a
   physical device that is paired but not connected.

## Run tests

- `xct` runs every run on its Macs and simulators. Narrow it with `--run <name>` and `--device <name>`
  (repeatable). Physical devices only when named with `--device` or with `--physical`: never test on one the user did
  not ask for.
- `xct <text>…` runs only tests whose `Target/Suite/test()` contains one of the texts. `xct list [text…]` prints the
  identifiers.
- Snapshot tests (swift-snapshot-testing): a missing reference is written and the test passes; a changed one fails
  with a diff. When the change is intended, `xct -u` rewrites it; never edit a reference by hand.
- A failure xct recognises carries a `hint:` line (in JSON, the issue's `hint`): it says what to do. Follow it before
  digging into the log.
- A failed UI test lists its `attachment:` files: screenshots (`.png`, `.jpeg`) you can read, screen recordings
  (`.mp4`), element descriptions (`.txt`) and a crashed runner's crash log (`.ips`). Look at the screenshot before
  guessing what the screen showed.
- A flaky test (`↻`, passed on a retry) still needs a fix: find it with `xct --repeat 20 <test>`. A failure that
  depends on the tests before it (state, a teardown) shows only when the whole set runs again: `xct --iterations 5
  [--run …] [filters]` runs it 5 times over and ends with which test failed in which pass, and each failing pass's
  log; never loop xct in the shell and grep its output.
- Speed: devices test at once. A long UI or snapshot run gets `"workers": N` (2 to 4 on a laptop): N copies of the
  simulator split its suites by the last run's durations, so the first run with workers balances by count only.
- Several agents may run xct at the same time: a second xct takes copies of busy simulators and its own build folder.
  A copy has only the settings of the configuration: put every setting the tests need there, never change one by hand.
  Never stop another agent's xct or its simulators.
- When xct sees an agent (`CLAUDECODE`, `CODEX_SANDBOX`, `AI_AGENT`, …) its report is minimal: only the failures,
  their hints, the log and the counts. After a fix, `xct --last-failed` runs only the tests that failed, on the
  devices where they failed; then run the whole set once.
- `xct --bail` stops at the first failure; `xct watch` reruns on file changes and `xct sim <device>` shows a
  simulator's screen in the terminal (both interactive, they never exit: do not run them yourself).
- For a machine-readable result use `xct --reporter json`: standard output is one JSON document with `success` and
  per run `outcome`, `tests` (each with `id`, `status`, `duration`, `issues` with `message`, `file`, `line`) and
  `errors`.
- Run xct in the foreground and read its output and exit status; do not tail or grep its log while it runs. The log
  and the `.xcresult` of a failed run are named in the report.
- Arguments after `--` go to xcodebuild unchanged.
