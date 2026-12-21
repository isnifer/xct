---
name: xct
description: Set up xct.config.ts for an Apple platform project (Xcode project, workspace or Swift package) and run its XCTest and Swift Testing tests with xct, a test runner shaped like vitest. Use when the user asks to configure xct, to run, filter or watch tests of an iOS, iPadOS, macOS, tvOS, watchOS or visionOS project, or when a project already has xct.config.ts.
---

# xct

xct builds a scheme, runs its tests on the devices `xct.config.ts` names and prints a short report, as vitest does for
JavaScript. Its exit status is the result: 0 passed; 1 a test failed, no test matched, or the command line is wrong; 2
the build failed; 74 a file could not be written (a full disk, usually); 78 the configuration is wrong or this Mac lacks
what it names; 130 interrupted. With several runs or devices the worst status wins.

## Set up the configuration

1. Check the tool: `xct --version`. Missing: tell the user to install it (`mise use github:isnifer/xct`, or
   `npx @isnifer/xct`; see the xct README); do not install it yourself.
2. Find what to test, from the project root:
   - `xcodebuild -list -json` in each directory with an `.xcodeproj`, `.xcworkspace` or `Package.swift`: the schemes.
     A test scheme usually ends in `Tests` or `UITests`; a Swift package tests every target with `<Package>-Package`.
   - The platforms each scheme supports: `SUPPORTED_PLATFORMS` in
     `xcodebuild -showBuildSettings -scheme <scheme> [-project …]`.
3. Find the devices this Mac has:
   - Simulator models and runtimes: `xcrun simctl list devicetypes` and `xcrun simctl list runtimes`.
   - Physical devices: `xcrun devicectl list devices` (the identifier column is the udid).
   Ask the user which devices the tests must run on when the project does not say; never guess a physical device.
4. Write `xct.config.ts` at the project root. `xct init` writes one from a person's answers to its questions: leave it
   to the user, do not drive it.

   ```ts
   import { defineConfig } from '@isnifer/xct'

   export default defineConfig({
     macs: { mac: {} },
     simulators: {
       iphone: { platform: 'iOS', model: 'iPhone 18 Pro', os: '27.0' },
     },
     physicalDevices: {
       'apple-tv': { platform: 'tvOS', udid: '<udid>' },
     },
     runs: [
       { name: 'packages', package: 'Packages', devices: ['mac'] },
       { name: 'ui', project: 'App.xcodeproj', scheme: 'AppUITests', devices: ['iphone'], workers: 3 },
     ],
   })
   ```

   - xct runs the file itself and serves `@isnifer/xct` to it: the project needs no `node_modules`. For the types in
     an editor the project may add `@isnifer/xct` as a dev dependency; it is not needed to run.
   - Every device is declared: this Mac under `macs` as `{}`, simulators under `simulators`, physical devices under
     `physicalDevices`; one name, one device. A simulator has `platform`, `model` (the exact device type name from
     `simctl list devicetypes`), optional `os` (default: the newest installed runtime that has the model) and optional
     `simulator` name. A physical device has `platform` and `udid`.
   - Give a simulator its own `simulator` name when another tool or project uses simulators of the same model: xct
     then never shares one.
   - For UI tests that type text, set `settings: { hardwareKeyboard: false }` on the simulator, and on iOS also
     `passwordAutoFill: false` when the app signs in. For screenshot tests fix what changes between runs:
     `reduceMotion: true` (iOS and tvOS), and on iOS `appearance: 'light'`, `contentSize: 'large'` and
     `statusBar: { time: '9:41', dataNetwork: 'wifi', wifiMode: 'active', wifiBars: 3, batteryState: 'charged', batteryLevel: 100 }`.
     To change per-subsystem `os_log` levels (for example silencing `com.apple.dt.xctest` on iOS 17 simulators), set
     `logging: { 'com.apple.dt.xctest': 'off' }` (`'off' | 'default' | 'info' | 'debug'`).
   - A run has `name`, `devices`, at most one of `project`, `workspace` or `package` (paths relative to the file),
     an optional `scheme` (needed when the directory has several), and optional `xcodebuildArgs`, `testEnvironment`
     (variables the tests see), `workers`, `retry`, `slowTestThreshold` (milliseconds) and `coverage`
     (`{ enabled, lines, targets }`). Put every setting the tests need in the file, never in exported environment
     variables: a mode such as recording snapshots is a run of its own with its `testEnvironment`.
   - Names of devices and runs are lower case letters, digits and dashes. A key the configuration does not know is
     refused, with its path, before anything builds.
5. Run `xct doctor` and fix every `×` line until it prints `ready`; it builds, boots and creates nothing. A `!` line is a
   warning: a device no run uses, a physical device that is paired but not connected.

## Run tests

- `xct` runs every run on its Macs and simulators. Narrow it with `--run <name>` and `--device <name>`
  (repeatable). Physical devices only when named with `--device` or with `--physical`: never test on one the user did
  not ask for.
- `xct <text>…` runs only tests whose `Target/Suite/test()` contains one of the texts; `--pass-with-no-tests` makes no
  match exit 0. `xct list [--run …] [text…]` builds each run once and prints `[run · device]` and each test's
  identifier; `xct list --json` prints them as JSON.
- Report: `--reporter agent` (the same as `minimal`) prints only what failed with its hints, a
  `rerun: xct --last-failed` line, the log and the counts. xct reads no variable that says an agent runs it: name the
  reporter on the command line.
  `--reporter verbose` prints a line per test.
- A failure xct recognises carries a `hint:` line: it says what to do. Follow it before digging into the log.
- A failed UI test lists its `attachment:` files: screenshots (`.png`, `.jpeg`) you can read, screen recordings
  (`.mp4`), element descriptions (`.txt`) and a crashed runner's crash log (`.ips`). Look at the screenshot before
  guessing what the screen showed.
- After a fix, `xct --last-failed` runs only the tests that failed, on the devices where they failed; then run the
  whole set once.
- Snapshot tests (swift-snapshot-testing): a missing reference is written and the test passes; a changed one fails.
  When the change is intended, `xct -u` rewrites it; never edit a reference by hand. On CI (`CI` set) nothing is
  recorded.
- A flaky test (`↻`, passed on a retry) still needs a fix: `xct --repeat 20 <test>` runs it up to 20 times and stops
  at its first failure. A failure that depends on the tests before it (state, a teardown) shows only when the whole
  set runs again: `xct --iterations 5 [--run …] [filters]` runs the choice 5 times over, each pass with its own logs;
  never loop xct in the shell and grep its output. `--retry N` sets the attempts after a failure for every run.
- `xct --bail 1` stops once one test failed, and no later run starts.
- `xct --coverage` measures line coverage of every run and prints it after the report; a run's `coverage.lines` fails
  it below that percent.
- Speed: devices test at once. A long UI or snapshot run gets `workers: N` (2 to 4 on a laptop): N copies of the
  simulator split its suites by the last run's durations, so the first run with workers balances by count only.
- Several agents may run xct at the same time: a second xct takes copies of busy simulators, its own build folder and
  its own folder of logs, `<run>-<device>-copy-2`.
  A copy has only the settings of the configuration: put every setting the tests need there, never change one by hand.
  Never stop another agent's xct or its simulators.
- For a machine-readable result use `--reporter json`: once all runs are done it writes vitest's JSON report to
  `.xct/json/output.json` next to `xct.config.ts` (or the file `--output-file json=<path>` names) and says where.
  It has `success`, vitest's counts (`numFailedTests`, …) and per run and device a `testResults` entry with an
  `assertionResults` entry per test; what vitest has no field for (issues with `file`, `line` and `hint`,
  attachments, the run's errors and log) is under `meta`. `--reporter junit` writes JUnit XML the same way.
- Run xct in the foreground and read its output and exit status; do not tail or grep its log while it runs. The log
  and the `.xcresult` of a failed run are named in the report.
- `xct watch` reruns on file changes and `xct sim <device>` shows a simulator's screen in the terminal: both are
  interactive and never exit, do not run them yourself.
- Arguments after `--` go to xcodebuild unchanged.
