---
name: vitest-xcode
description: Configure and run XCTest and Swift Testing suites inside Vitest using @isnifer/vitest-xcode on Node.js or Bun. Use when setting up vitest.config.ts for an Apple platform project, running Swift tests through Vitest, or working in a repository that imports @isnifer/vitest-xcode.
---

# vitest-xcode

`@isnifer/vitest-xcode` is a Vitest plugin and custom pool that runs native XCTest and Swift Testing suites through xct's `xcodebuild` pipeline and reports `File > Suite > Test` trees (with Swift `file:line` failure stacks) to Vitest.

## Set up

1. Ensure `xct.config.ts` exists at the project root and passes `xct doctor`. For creating or fixing `xct.config.ts`, follow the `xct` skill.
2. Check that `vitest` (`^5.1.0`) and `@isnifer/vitest-xcode` are installed in `package.json`. If missing, tell the user to install them (`npm install -D @isnifer/vitest-xcode vitest`); do not install globally.
3. Write `vitest.config.ts`:

   ```ts
   import { xcode } from '@isnifer/vitest-xcode'
   import { defineConfig } from 'vitest/config'

   export default defineConfig({
     root: import.meta.dirname,
     plugins: [xcode()],
   })
   ```

   - Always include `root: import.meta.dirname` when the config may be invoked with `--config` from another working directory (such as a monorepo root or workspace script).
   - Options accepted by `xcode(options)`:
     - `config`: inline `XctConfig` (`macs`, `simulators`, `physicalDevices`, `runs`) — when provided, no `xct.config.ts` file is required.
     - `runs`: `string[]` — run names (default: every run).
     - `devices`: `string[]` — device names from `xct.config.ts` (default: Macs and simulators, excluding physical devices).
     - `physical`: `boolean` — include physical devices when `devices` is omitted. Only enable when the user asks.
     - `include`: `string[]` — Swift test file globs (default: `['**/*Tests.swift']`).
     - `xcodebuildArgs`: `string[]` — extra arguments appended to `xcodebuild`.

## Run tests

- Node.js (uses `dist/node.js` with `@effect/platform-node` and PID-file locks):
  `npx vitest run` (or `vitest run` inside package scripts).
- Bun (uses `dist/bun.js` via the `bun` export condition with `@effect/platform-bun` and kernel `flock`):
  `bun --bun vitest run`.
- Filter to specific Swift files by passing filename substrings: `npx vitest run SwiftTestingTests.swift`.
- Standard Vitest CLI flags are forwarded to xct: `-t <pattern>` (test name filter), `--bail <n>`, `--retry <n>`, `-u` (`updateSnapshots` for `swift-snapshot-testing`), `--coverage` (measures `xccov` line coverage and fails when below `coverage.lines`), and reporters (`--reporter=json`, `--reporter=junit`, `--reporter=verbose`).
- Exported Xcode failure attachments (`XCTAttachment`, screenshots, crash logs) are attached to Vitest `test.annotations`.

## Architecture and limits

- **Single batched build:** all planned `.swift` files in a run share one `xcodebuild build-for-testing` and `test-without-building` pass; results are sliced back to each file by matching top-level `XCTestCase` classes, top-level `@Suite` types and top-level `@Test` functions parsed from each file.
- **File naming:** only files matching `include` (`**/*Tests.swift` by default) are discovered. Files containing only `#if` branches inactive on the target platform report 0 tests and pass.
- **Watch mode:** editing a `*Tests.swift` file reruns only that file via `watchTriggerPatterns`; editing `Sources/**/*.swift`, `Package.swift`, `project.pbxproj` or `xct.config.ts` reruns the suite via `forceRerunTriggers`.
- **Not supported:** `vi`, `expect`, JS snapshots and V8/Istanbul coverage.
