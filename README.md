# xct

Run the XCTest and Swift Testing tests of an Apple platform project the way vitest runs JavaScript tests: one short
command, a clean report, honest exit codes. macOS, iOS, tvOS, watchOS and visionOS.

```console
$ xct
 RUN  unit · Sample · mac · macOS
 building for testing…
 × SampleTests/ArithmeticTests (4 tests | 1 failed) 437ms
   × testFailsOnPurpose() 434ms
 ✓ SampleTests/Addition (5 tests) 1ms

⎯⎯⎯ Failed Tests 1 ⎯⎯⎯

 FAIL  SampleTests/ArithmeticTests/testFailsOnPurpose()
XCTAssertEqual failed: ("4") is not equal to ("5") - two and two
  ❯ Tests/SampleTests/ArithmeticTests.swift:7

 log: ~/Library/Caches/xct/Sample-27ed2c7e/unit-mac/test.log

 Tests     1 failed | 7 passed | 2 skipped (10)
 Duration  9.21s (build 1.46s, tests 7.75s)
```

## Install

Needs Xcode 26 or newer; checked with Xcode 26.6 (CI) and 27.3.

```sh
git clone https://github.com/isnifer/xct && cd xct
mise run install    # builds a release xct into ~/.local/bin
```

## Configure

`xct.config.json` at the root of the project names every device the tests run on (Macs, simulators and physical
devices) and the runs xct makes on them. The schema gives editors completion and checks; `xct doctor` checks the file and
this Mac.

`xct init` writes it for you: it finds the projects, workspaces and packages, asks which schemes to test, on this Mac or
on which simulators (models and versions this Mac has), and which devices each run tests on, then checks the file as
`xct doctor` does. Answers are numbers; Enter takes all. Settings, workers, retry and coverage you add after, with the
schema's completion.

```json
{
  "$schema": "https://raw.githubusercontent.com/isnifer/xct/master/schema/xct.config.schema.json",
  "macs": { "mac": {} },
  "simulators": {
    "iphone": { "platform": "iOS", "model": "iPhone 17 Pro", "os": "26.2" },
    "ipad": {
      "platform": "iOS",
      "model": "iPad Pro 11-inch (M4)",
      "simulator": "App iPad",
      "settings": { "hardwareKeyboard": false, "passwordAutoFill": false }
    },
    "apple-tv": { "platform": "tvOS", "model": "Apple TV 4K (3rd generation)" }
  },
  "physicalDevices": {
    "living-room": { "platform": "tvOS", "udid": "00008110-0000000000000000" }
  },
  "runs": [
    { "name": "packages", "package": "Packages", "devices": ["mac"] },
    { "name": "ui", "project": "App.xcodeproj", "scheme": "AppUITests", "devices": ["iphone", "ipad"] },
    { "name": "tv", "project": "App.xcodeproj", "scheme": "TVUITests", "devices": ["apple-tv", "living-room"] }
  ]
}
```

A run tests on three kinds of devices, each declared under a name of your choice:

- This Mac, under `macs`: `{}`.
- A simulator, under `simulators`: `platform` (`iOS`, `tvOS`, `watchOS`, `visionOS`) and `model`, the device type as
  `xcrun simctl list devicetypes` names it. `os` picks the runtime (`"26"` or `"26.2"`, default the newest installed
  one that has the model). The schema suggests the models and versions of the newest Xcode at xct's release; `xct
  doctor` checks them against this Mac. xct uses the simulator named `simulator`, or the one named like the model, and
  creates it the first time; simulators with other names are never touched. It shuts down the simulators it booted
  when it ends. `settings` are applied before each run:
  - `hardwareKeyboard: false` types through the on-screen keyboard. With the Mac's keyboard connected iOS shows its
    shortcut bar instead, and XCUITest can wait a minute at each step while a text field has focus.
  - `passwordAutoFill: false` (iOS) stops iOS offering to save a password over the app after a sign-in.
  - `statusBar` (iOS) fixes the status bar, as `xcrun simctl status_bar <udid> override` does, under the same names:
    `time`, `dataNetwork`, `wifiMode`, `wifiBars`, `cellularMode`, `cellularBars`, `operatorName`, `batteryState`,
    `batteryLevel`. Screenshots then do not change with the clock, the network or the battery.
  - `reduceMotion` (iOS, tvOS) turns on Reduce Motion, which UIKit, SwiftUI and the tvOS focus engine follow, so
    snapshots catch no half-finished animation.
  - `appearance` (`light`, `dark`), `increaseContrast` and `contentSize` (the Dynamic Type size, e.g. `large`,
    `accessibility-large`) (iOS), as `xcrun simctl ui` sets them.
- A physical device, under `physicalDevices`: `platform` and `udid`, as `xcrun devicectl list devices` shows it. Bare
  `xct` never tests on one, since someone may be using it: name it with `--device`, or add `--physical`.

A run builds one scheme and tests it on each of its `devices`:

- `project`, `workspace` or `package` (the directory of a Swift package), relative to the configuration; none: the
  configuration's directory.
- `scheme`: optional when there is only one, or for the `<Package>-Package` scheme of a package.
- `xcodebuildArgs`: more xcodebuild arguments, such as build settings. xct passes `-collect-test-diagnostics never`,
  since the sysdiagnose xcodebuild takes on a failure holds the run up to 10 minutes; `on-failure` here brings it back.
- `retry`: attempts after a failure, as vitest's `retry`; a test that passes on one is reported flaky. `--retry`
  overrides it.
- `workers`: copies of each simulator that test at once, as vitest's `maxWorkers`; default 1. xct splits the suites
  between them, a suite never split, by the durations of the last run (the longest suite first, each to the copy with
  the least time so far), and merges their result bundles into one report. Each copy gets the device's settings. On a
  Mac or a physical device the tests run in one process.
- `coverage`: `{ "enabled": true, "lines": 80, "targets": ["Kit"] }`. Line coverage is measured with `--coverage` or
  `enabled`; below `lines` percent the run fails, as with vitest's thresholds. `targets` default to every target that
  is not a test target.
- `slowTestThreshold`: milliseconds after which a passing test shows as slow, in yellow under its suite; default 300,
  as in vitest. UI tests want more.
- `testEnvironment`: environment variables the tests see, e.g. `{ "SNAPSHOT_TESTING_RECORD": "all" }`. A run that
  records snapshots is then a run of its own, and nothing needs exporting.

Names of devices and runs are lower case letters, digits and dashes.

## Run

```sh
xct                               # every run on its Macs and simulators
xct --run ui --device ipad        # some runs, some devices, physical ones included; repeat for more
xct --run tv --physical           # also on the physical devices of the chosen runs
xct Login Checkout/testPays       # only tests whose Target/Suite/test() contains one of these
xct --bail                        # stop at the first failed test
xct -u                            # rewrite the snapshots that do not match
xct --retry 2                     # run a failed test again up to twice; one that passes is flaky, not failed
xct --repeat 20 Login             # run each test up to 20 times, stopping at its first failure
xct --iterations 5 --run ui       # run every chosen test 5 times over, in order; each pass keeps its own log
xct --coverage                    # line coverage per target, checked against the run's coverage.lines
xct --last-failed                 # only the tests that failed in the last runs, on the devices where they failed
xct --reporter verbose            # a line per test instead of per suite
xct --reporter minimal            # only the failures and the counts (alias: agent)
xct --reporter json               # one JSON document on standard output, nothing else
xct --reporter default --reporter junit --output-file junit=report.xml   # JUnit XML for CI, human report too
xct watch                         # run again on every file change; keys: a all, f failed, u update snapshots, q quit
xct list                          # print the identifiers of the tests
xct sim iphone                    # the screen of a simulator device, a few times a second, in this terminal
xct doctor                        # check the configuration and this Mac
xct -- -parallel-testing-enabled NO   # anything after -- goes to xcodebuild
```

Colors appear only on a terminal; `NO_COLOR` turns them off and `FORCE_COLOR` on.

`xct sim <device>` draws the screen of the device's simulator in the Kitty graphics protocol, which Kitty, Ghostty and
Rex draw, whole and centered in the pane: the copy an xct tests on when the simulator is busy, and a waiting line while
none is booted. A run with workers tests on several copies: `--worker 2` shows the second. In Rex, `xct watch` opens a
pane next to itself for each simulator it tests on, one per worker, and closes them when it ends.

On a terminal xct also reports its state to the tab in the Program Status Protocol (OSC 7501) that
[Rex](https://www.superlogical.com/rex/docs/build/program-status.md) shows: working with the counts so far, then done or
error, one record per device when several test at once. Terminals that do not know it ignore it.

## CI

On GitHub Actions xct adds `--reporter github-actions` by itself, as vitest does: every failure becomes an annotation on
its line of the pull request. Other CI systems read JUnit: `--reporter junit --output-file junit=report.xml`. When a
json or junit report writes to standard output, the human report moves to standard error.

## Hints

A failure xct recognises gets a `hint:` line under it, and `hint` in the JSON report, saying what to do: a test over
its execution time allowance, a Keychain refused for a missing entitlement, a changed snapshot, a device xcodebuild
cannot see. Configuration problems and `xct doctor` name the fix in the message itself.

## Speed

- Devices test at once, each in its own lane: a lane runs its device's runs in the order of the configuration. The live
  lines carry the device's name and a run ends in one line with its counts; when all are done, one report shows what
  failed on every device, a line per run and the counts of all, like vitest's over its workers. The builds of one xct take
  turns, since they share the build folder and xcodebuild already uses every core; the tests overlap.
- `workers` splits a run's suites between copies of the simulator.
- Simulators stay booted between the runs of one xct and go down when it ends; watch keeps them up.

## Several xct at once

Two agents or terminals can run xct on one Mac at the same time. Each xct holds its simulators and its build folder
until it exits:

- A simulator another xct holds, or one booted outside xct (Xcode, a script), is in use: xct takes a copy of it, the
  same simulator with a number after its name (`App iPad 2`), created the first time and reused later, and says so.
  A copy has only the settings of `xct.config.json`: keep every setting the tests depend on there, none by hand.
- The first xct builds a project in the standard DerivedData; one running next to it builds in a folder of its own in
  xct's caches, reused later. A `-derivedDataPath` in `xcodebuildArgs` or after `--` wins.

## Snapshots

xct understands [swift-snapshot-testing](https://github.com/pointfreeco/swift-snapshot-testing) the way vitest
handles its own snapshots:

- A snapshot without a reference is written and its test passes; the report lists it with `+` and its file.
- A snapshot that does not match fails its test with the library's diff. `xct -u` rewrites it, lists it with `~` and
  the test passes.
- On CI (`CI` set) nothing is written: a missing reference fails, so a forgotten reference never passes unnoticed.
- The summary counts them: `Snapshots 1 written | 2 updated | 1 failed`.

## Exit status

| Status | Meaning |
| --- | --- |
| 0 | every test passed |
| 1 | a test failed, no test matched the filters, or the test session failed |
| 2 | the build failed |
| 64 | bad command line |
| 70 | a tool (xcodebuild, simctl, xcresulttool) failed before any test ran |
| 78 | bad configuration, or this Mac lacks what it names |
| 130 | interrupted (Ctrl-C) |

With several runs or devices the worst status wins.

## How it works

1. `xcodebuild build-for-testing` with a result bundle. Build errors come from `xcresulttool get build-results`.
2. With filters: `xcodebuild test-without-building -enumerate-tests`, then an `-only-testing` for each matching test.
3. `xcodebuild test-without-building` with a result bundle and a result stream, once per worker with its suites as
   `-only-testing`; `xcresulttool merge` joins the workers' bundles. The live lines come from the result
   stream; the final report and the exit status come from `xcresulttool get test-results tests`, whose JSON schema
   Apple documents and versions (xct pins schema 0.3.0). The result stream format is not documented: if a newer Xcode
   changes it, xct warns once and drops the live lines, the final report stays right.

The whole xcodebuild log and the result bundles of the last run of each run and device live in
`~/Library/Caches/xct/<project>/<run>-<device>/`. What Xcode attached to the failed tests (screenshots, screen
recordings, element descriptions, the crash log of a runner that crashed) is exported into its `attachments/`, and each
file shows as an `attachment:` line under its failure and in the JSON report's `attachments`. UI snapshots open only in
Xcode, from the `.xcresult`.

Checked by hand with Xcode 27.2: macOS, and iOS 27, tvOS 27.2 and watchOS 27.0 simulators. CI runs the tests on the newest
Xcode of GitHub's macOS runners.

## Known limits

- Ctrl-C and `--bail` stop xcodebuild the way Xcode does, and xcodebuild can take up to about 30 seconds to cancel the
  test session; the test it stopped is reported as failed.
- A parameterized Swift Testing test counts once or once per argument, depending on the Xcode version.

## Agents

[`skills/xct/SKILL.md`](skills/xct/SKILL.md) teaches a coding agent to write the configuration and run the tests.

When an AI coding agent runs xct, the report is `minimal`, as in vitest: no live lines, no passing suites and no
duration, only the failures with their hints, the log, `rerun: xct --last-failed` and the counts. xct knows an agent by
the variables vitest's std-env reads (`CLAUDECODE`, `CODEX_SANDBOX`, `GEMINI_CLI`, `CURSOR_AGENT`, …), or by `AI_AGENT`.
A `--reporter` given on the command line wins.

## Develop

```sh
mise tasks                   # every command
mise run test                # unit tests, run by this xct itself (xct.config.json)
mise run test:integration    # unit tests, then the built xct on the fixtures in Fixtures/
```
