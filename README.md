# xct

Run the XCTest and Swift Testing tests of an Apple platform project the way vitest runs JavaScript tests: one short
command, a clean report, honest exit codes. macOS, iOS, tvOS, watchOS and visionOS.

```console
$ xct
 RUN  Sample · macOS
 building for testing…
 × SampleTests/ArithmeticTests (3 tests | 1 failed) 437ms
   × testFailsOnPurpose() 434ms
 ✓ SampleTests/Addition (5 tests) 1ms

⎯⎯⎯ Failed Tests 1 ⎯⎯⎯

 FAIL  SampleTests/ArithmeticTests/testFailsOnPurpose()
XCTAssertEqual failed: ("4") is not equal to ("5") - two and two
  ❯ Tests/SampleTests/ArithmeticTests.swift:7

 log: ~/Library/Caches/xct/Sample-27ed2c7e/Sample/test.log

 Tests     1 failed | 7 passed (8)
 Duration  9.21s (build 1.46s, tests 7.75s)
```

## Install

Needs Xcode 16 or newer.

```sh
git clone https://github.com/isnifer/xct && cd xct
mise run install        # or: swift build -c release, then copy .build/release/xct onto your PATH
```

## Use

```sh
xct                              # build and run every test
xct Login Checkout/testPays      # only tests whose Target/Suite/test() contains one of these
xct --platform iOS               # on the newest iOS simulator, a booted one first
xct --platform tvOS --device "Apple TV 4K (3rd generation)" --os 18.3
xct --bail                       # stop at the first failed test
xct --reporter verbose           # a line per test instead of per suite
xct --reporter json              # one JSON document on standard output, nothing else
xct watch                        # run again on every file change
xct list                         # print the identifiers of the tests
xct -- -parallel-testing-enabled NO   # anything after -- goes to xcodebuild
```

Without a configuration xct tests the only scheme of the current directory (or its `<Package>-Package` scheme) on the
Mac. Colors appear only on a terminal; `NO_COLOR` turns them off and `FORCE_COLOR` on.

## xct.json

The nearest `xct.json` in the current directory or above it names the runs; `xct` runs them all in order, `--run <name>`
picks some. Command line options override a run field by field.

```json
{
  "runs": [
    { "name": "package", "directory": "Packages", "platform": "macOS" },
    {
      "name": "ipad",
      "project": "App.xcodeproj",
      "scheme": "AppUITests",
      "platform": "iOS",
      "device": "iPad Pro 11-inch (M4)",
      "os": "18.3",
      "simulator": "App iPad",
      "xcodebuildArgs": ["SWIFT_ACTIVE_COMPILATION_CONDITIONS=UI_TESTS"]
    },
    { "name": "apple-tv", "project": "App.xcodeproj", "scheme": "TVUITests", "destination": "platform=tvOS,id=<udid>" }
  ]
}
```

- `project` / `workspace`, `directory`: what xcodebuild builds and where it runs, relative to `xct.json`.
- `scheme`: optional when there is only one.
- `platform`: `macOS` (default), `iOS`, `tvOS`, `watchOS`, `visionOS`.
- `device`: a simulator device type; `os`: a runtime version (default: the newest installed).
- `simulator`: a simulator of the run's own by name, created from `device` and `os` the first time.
- `destination`: a raw xcodebuild `-destination`, e.g. a real device; wins over the fields above.
- Simulators xct boots are shut down when it exits; simulators that were already running are left alone.

## Exit status

| Status | Meaning |
| --- | --- |
| 0 | every test passed |
| 1 | a test failed, no test matched the filters, or the test session failed |
| 2 | the build failed |
| 64 | bad command line |
| 70 | a tool (xcodebuild, simctl, xcresulttool) failed before any test ran |
| 78 | bad configuration: `xct.json`, an unknown platform, a missing runtime or device type |
| 130 | interrupted (Ctrl-C) |

With several runs the worst status wins.

## How it works

1. `xcodebuild build-for-testing` with a result bundle. Build errors come from `xcresulttool get build-results`.
2. With filters: `xcodebuild test-without-building -enumerate-tests`, then the matching identifiers go to
   `-only-testing`.
3. `xcodebuild test-without-building` with a result bundle and a result stream. The live lines come from the result
   stream; the final report and the exit status come from `xcresulttool get test-results tests`, whose JSON schema
   Apple documents and versions (xct pins schema 0.5.0). The result stream format is not documented: if a newer Xcode
   changes it, xct warns once and drops the live lines, the final report stays right.

The whole xcodebuild log and the result bundles of the last run live in `~/Library/Caches/xct/<project>/<run>/`; open
the `.xcresult` in Xcode for screenshots and attachments.

Checked with Xcode 27.2: macOS, and iOS 27.2, tvOS 27.2 and watchOS 27.0 simulators. CI runs the tests on the newest
Xcode of GitHub's macOS runners.

## Known limits

- Ctrl-C and `--bail` stop xcodebuild the way Xcode does, and xcodebuild can take up to about 30 seconds to cancel the
  test session; the test it stopped is reported as failed.
- A parameterized Swift Testing test is one test in the final report and a line per argument in the verbose live
  report.

## Develop

`mise tasks` lists the commands: `mise run test` for the unit tests, `mise run test:integration` to also run the built
xct on the fixture packages in `Fixtures/`.
