# Configuration

`xct.config.ts` at the root of the project names every device the tests run on and the runs xct makes on them. Its
default export is the configuration, typed by `defineConfig`:

```ts
import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  macs: { mac: {} },
  simulators: {
    iphone: { platform: 'iOS', model: 'iPhone 18 Pro', os: '27.0' },
    ipad: {
      platform: 'iOS',
      model: 'iPad Pro (11-inch) (4th generation)',
      simulator: 'App iPad',
      settings: { hardwareKeyboard: false, passwordAutoFill: false, reduceMotion: true },
    },
    'apple-tv': { platform: 'tvOS', model: 'Apple TV 4K (3rd generation)' },
  },
  physicalDevices: {
    'living-room': { platform: 'tvOS', udid: '00008110-0000000000000000' },
  },
  runs: [
    { name: 'packages', package: 'Packages', devices: ['mac'] },
    { name: 'ui', project: 'App.xcodeproj', scheme: 'AppUITests', devices: ['iphone', 'ipad'], workers: 3 },
    { name: 'tv', project: 'App.xcodeproj', scheme: 'TVUITests', devices: ['apple-tv', 'living-room'] },
  ],
})
```

xct runs the file with its own bun and serves `@isnifer/xct` to it, so the project needs no `node_modules`. Names of
devices and runs are lower case letters, digits and dashes. A configuration xct cannot use stops the run before anything
builds, with every problem and its path, and exit code 78.

## Devices

Each device is declared once, under a name of your choice, in one of three sections.

### This Mac: `macs`

`{}`: a Mac takes no settings.

### Simulators: `simulators`

- `platform`: `iOS`, `tvOS`, `watchOS` or `visionOS`.
- `model`: the device type as `xcrun simctl list devicetypes` names it. Your editor suggests the models of the newest
  Xcode at xct's release.
- `os`: the runtime, `"27"` or `"27.2"`; by default the newest installed runtime of the platform that has the model.
- `simulator`: the name of the simulator to use; by default the one named like the model. xct creates it the first time
  and never touches simulators with other names. It shuts down the simulators it booted when it ends.
- `settings`, applied before each run:
  - `hardwareKeyboard: false` types through the on-screen keyboard. With the Mac's keyboard connected iOS shows its
    shortcut bar instead, and XCUITest can wait a minute at each step while a text field has focus.
  - `passwordAutoFill: false` (iOS) stops iOS offering to save a password over the app after a sign-in.
  - `statusBar` (iOS) fixes the status bar, as `xcrun simctl status_bar <udid> override` does, under the same names:
    `time`, `dataNetwork`, `wifiMode`, `wifiBars`, `cellularMode`, `cellularBars`, `operatorName`, `batteryState`,
    `batteryLevel`. A `time` that is a date is ISO 8601 with fractions of a second, `"2026-12-14T05:41:00.000Z"`, or
    any text, `"9:41"`. Screenshots then do not change with the clock, the network or the battery.
  - `reduceMotion` turns on Reduce Motion, which UIKit, SwiftUI and the tvOS focus engine follow, so snapshots catch no
    half-finished animation. xct reads it back and writes it again until it holds: right after its first boot a
    simulator can reset it.
  - `logging` sets per-subsystem os_log levels (`off`, `default`, `info`, `debug`) with
    `xcrun simctl spawn <udid> log config --subsystem <name> --mode level:<level>`, e.g.
    `logging: { 'com.apple.dt.xctest': 'off' }`, including on every simulator copy xct makes.
  - `appearance` (`light`, `dark`), `increaseContrast` and `contentSize`, the Dynamic Type size such as `large` or
    `accessibility-large` (iOS), as `xcrun simctl ui` sets them.

### Physical devices: `physicalDevices`

`platform` and `udid`, as `xcrun devicectl list devices` shows it. Bare `xct` never tests on one, since someone may be
using it: name it with `--device`, or add `--physical`.

## Runs

A run builds one scheme and tests it on each of its `devices`:

- `project`, `workspace` or `package` (the directory of a Swift package), relative to the configuration; none: the
  configuration's directory.
- `scheme`: optional when there is only one, or for the `<Package>-Package` scheme of a package.
- `devices`: names from `macs`, `simulators` and `physicalDevices`.
- `xcodebuildArgs`: more xcodebuild arguments, such as build settings. xct passes `-collect-test-diagnostics never`,
  since the sysdiagnose xcodebuild takes on a failure holds the run up to 10 minutes; `on-failure` here brings it back.
- `testEnvironment`: variables the tests read from their environment, e.g. `{ SNAPSHOT_TESTING_RECORD: 'all' }`;
  `-u` and CI set `SNAPSHOT_TESTING_RECORD` over it (see [Snapshots](running.md#snapshots)).
- `workers`: copies of each simulator that test at once, as vitest's `maxWorkers`; default 1. xct splits the suites
  between them, a suite never split, by the durations of the last run (the longest suite first, each to the copy with
  the least time so far), and merges their results into one report. Each copy gets the device's settings. On a Mac or a
  physical device the tests run in one process.
- `retry`: attempts after a failure, as vitest's `retry`; a test that passes on one is reported flaky. `xct --retry N`
  overrides it for every run, and `xct --repeat N` replaces it with repeating each test until it fails.
- `slowTestThreshold`: milliseconds after which a passing test shows as slow, under its suite; default 300, as in
  vitest. UI tests want more.

- `coverage`: line coverage, measured by xcodebuild and read with `xcrun xccov`, written after the run's report as
  vitest writes its coverage report. `enabled` measures it on every run, not only under `xct --coverage`; `targets`
  names the targets to measure, by default every target that is not a test target; `lines` is the percent of their
  lines the tests must run, below which the run fails, as vitest's `coverage.thresholds.lines`. Unlike vitest, xct
  checks it only when every chosen test ran: a filter or `--last-failed` leaves most lines unrun.
