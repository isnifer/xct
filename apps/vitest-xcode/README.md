# @isnifer/vitest-xcode

**Run XCTest and Swift Testing suites of an Apple platform project inside Vitest.**

A Vitest plugin and custom pool powered by [xct](../../README.md). macOS, iOS, tvOS, watchOS and visionOS.

```console
$ vitest run
 ✓ Tests/SampleTests/SystemSettingsTests.swift (0 test) 0ms
 ✓ Tests/SampleTests/FlakyTests.swift (1 test) 1ms
 ❯ Tests/SampleTests/ArithmeticTests.swift (4 tests | 1 failed | 1 skipped) 4405ms
   ❯ ArithmeticTests (4)
     ✓ testAdds() 2ms
     × testFailsOnPurpose() 4399ms
     ↓ testSkips() 3ms
     ✓ testTakesTime() 1ms
 ❯ Tests/SampleTests/SwiftTestingTests.swift (5 tests | 1 failed | 1 skipped) 1ms
   ❯ Addition (5)
     ✓ Nested (1)
       ✓ addsNegative() 0ms
     ↓ disabled() 0ms
     ✓ addsArguments(value:) 0ms
     × failsOnPurpose() 0ms
     ✓ addsZero() 0ms

⎯⎯⎯ Failed Tests 2 ⎯⎯⎯

 FAIL  Tests/SampleTests/ArithmeticTests.swift > ArithmeticTests > testFailsOnPurpose()
XcodeTestFailure: XCTAssertEqual failed: ("4") is not equal to ("5") - two and two
 ❯ testFailsOnPurpose() Tests/SampleTests/ArithmeticTests.swift:7:1

 FAIL  Tests/SampleTests/SwiftTestingTests.swift > Addition > failsOnPurpose()
XcodeTestFailure: Expectation failed: Sample.add(1, 1) == 3
Sample.add(1, 1) → 2
 ❯ failsOnPurpose() Tests/SampleTests/SwiftTestingTests.swift:8:1

 Test Files  2 failed | 2 passed (4)
      Tests  2 failed | 6 passed | 2 skipped (10)
```

## Why

- **Native Vitest ecosystem.** Every Vitest reporter (default, verbose, JSON, JUnit, GitHub Actions), `--ui` and editor
  test runner works on your Swift suites.
- **One build per run.** Parallel Vitest workers coordinate through a single `xcodebuild build-for-testing` and
  `test-without-building` pass, then slice results back to each `.swift` file.
- **Native Node.js and Bun builds.** Conditional exports ship a clean Node.js bundle (`@effect/platform-node`,
  PID-file locks) as `default` and a Bun bundle (`@effect/platform-bun`, kernel `flock`) under the `bun` condition.
- **Same configuration as xct.** Devices, simulator settings, schemes and runs come from `xct.config.ts`.

## Install

Requires macOS with Xcode and Vitest `^5.1.0`.

```sh
npm install -D @isnifer/vitest-xcode vitest
```

## Quick start

1. Add an `xct.config.ts` at the project root (see [xct configuration](../../docs/configuration.md)).
2. Add `vitest.config.ts`:

```ts
import { xcode } from '@isnifer/vitest-xcode'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [xcode()],
})
```

3. Run Vitest on Node.js or Bun:

```sh
npx vitest run                        # every Swift test file (Node.js)
bun --bun vitest run                  # native Bun build
npx vitest run SwiftTestingTests.swift # filter by Swift file
```

## Options

```ts
xcode({
  runs: ['unit'],                 // xct.config.ts run names; default: all runs
  devices: ['mac'],               // xct.config.ts device names; default: all Macs and simulators
  physical: false,                // include physical devices when devices is empty
  include: ['**/*Tests.swift'],   // Swift test file globs
  xcodebuildArgs: [],             // extra arguments passed to xcodebuild
})
```

If you invoke Vitest with `--config` from a different working directory, set `root: import.meta.dirname` in
`vitest.config.ts` so Vitest resolves Swift files and `xct.config.ts` relative to the config file.

## Known limits

- Vitest's JS-only features (`vi`, `expect`, JS snapshots, V8/Istanbul coverage) do not apply to Swift tests.
- Watch mode (`watchTriggerPatterns` for `.swift` sources) is not wired yet.
- Vitest's custom pool API is experimental; peer dependency targets Vitest `^5.1.0`.

## License

[MIT](../../LICENSE)
