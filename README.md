<div align="center">

# xct

**Run the XCTest and Swift Testing tests of an Apple platform project the way vitest runs JavaScript tests.**

One short command, a clean report, honest exit codes. macOS, iOS, tvOS, watchOS and visionOS.

[![CI](https://github.com/isnifer/xct/actions/workflows/test.yml/badge.svg?branch=master)](https://github.com/isnifer/xct/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/isnifer/xct?label=release)](https://github.com/isnifer/xct/releases/latest)
[![npm](https://img.shields.io/npm/v/@isnifer/xct?label=npm)](https://www.npmjs.com/package/@isnifer/xct)
[![License: MIT](https://img.shields.io/github/license/isnifer/xct)](LICENSE)
![macOS](https://img.shields.io/badge/macOS-Apple%20silicon%20%7C%20Intel-black?logo=apple)
![Built with Effect and Bun](https://img.shields.io/badge/built%20with-Effect%20%C2%B7%20Bun-white)

</div>

```console
$ xct --run failing
 × |failing · mac| SampleTests/ArithmeticTests (4 tests | 1 failed) 389ms
   × testFailsOnPurpose() 386ms
 ✓ |failing · mac| SampleTests/FlakyTests (1 test) 1ms
 × |failing · mac| SampleTests/Addition (4 tests | 1 failed) 3ms
   × failsOnPurpose() 2ms

⎯⎯⎯ Failed Tests 2 ⎯⎯⎯

FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()
XCTAssertEqual failed: ("4") is not equal to ("5") - two and two
  ❯ Tests/SampleTests/ArithmeticTests.swift:7

FAIL SampleTests/Addition/failsOnPurpose()
Expectation failed: Sample.add(1, 1) == 3
Sample.add(1, 1) → 2
  ❯ Tests/SampleTests/SwiftTestingTests.swift:8

 log: ~/Library/Caches/xct/Sample-32ab9ec7/failing-mac/test.log

 Tests     2 failed | 6 passed | 2 skipped (10)
 Duration  4.36s (build 2.29s, tests 2.08s)
```

## Why

- **One command for every device.** The Mac, simulators and physical devices of a project test at once, each in its own
  lane, and one report sums them up.
- **A report you can read.** A line per suite, every failure with its message and the line it failed on, the log and
  the attachments Xcode took.
- **Simulators set up for you.** xct finds or creates each simulator, applies its settings (keyboard, status bar,
  Reduce Motion, appearance) before every run and shuts it down at the end.
- **Fast.** `workers` splits a run's suites between copies of a simulator by the durations of the last run.
- **Watch mode.** `xct watch` runs the tests again on every file change; in [Rex](https://www.superlogical.com/rex) it
  shows the screen of each simulator in a pane next to itself.

## Install

A single binary for macOS on Apple silicon and Intel; Node is not needed. Checked with Xcode 27.3.

```sh
mise use github:isnifer/xct@0.22.0   # mise, from the release binaries
npx @isnifer/xct                     # npm, or bunx @isnifer/xct
```

Or take `xct-darwin-arm64.tar.gz` or `xct-darwin-x86_64.tar.gz` from the
[latest release](https://github.com/isnifer/xct/releases/latest).

## Quick start

`xct.config.ts` at the root of the project names the devices and the runs xct makes on them. `xct init` writes one
from the answers to a few questions: which projects, workspaces and packages to test, which schemes, on this Mac and
which simulators; then it checks it as `xct doctor` does.

```ts
import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  macs: { mac: {} },
  simulators: {
    iphone: { platform: 'iOS', model: 'iPhone 18 Pro', settings: { hardwareKeyboard: false } },
  },
  runs: [
    { name: 'unit', package: 'Packages', devices: ['mac'] },
    { name: 'ui', project: 'App.xcodeproj', scheme: 'AppUITests', devices: ['iphone'], workers: 3 },
  ],
})
```

xct serves `@isnifer/xct` to the configuration itself, so the project needs no `node_modules`. For the types in the
editor, add it as a dev dependency: `npm install -D @isnifer/xct`. Then:

```sh
xct                          # every run on the Mac and the simulators
xct --run ui --device iphone # some runs, some devices
xct Login Checkout/testPays  # only the tests whose Target/Suite/test() contains one of these
xct watch                    # again on every change; keys: a all, f failed, u update snapshots, q quit
xct skill setup              # teach Claude Code, Codex, OpenCode and Pi on this Mac to use xct
```

## Documentation

- [Configuration](docs/configuration.md): devices, simulator settings and runs.
- [Running tests](docs/running.md): the command line, filters, watch mode, Ctrl-C and exit codes.
- [How it works](docs/how-it-works.md): what xct asks xcodebuild, where the logs live, several xct at once, known
  limits.
- [Vitest plugin (`@isnifer/vitest-xcode`)](apps/vitest-xcode/README.md): run XCTest and Swift Testing suites inside
  Vitest on Node.js or Bun.

## Develop

```sh
bun install
bun run test                               # unit tests
bun run test:integration                   # the built xct and vitest-xcode on Fixtures/, with Xcode
bun run typecheck && bun run lint && bun run format:check
bun run release <patch|minor|major|X.Y.Z>  # bump, check, tag, GitHub release and publish to npm (--dry-run to preview)
```

`bun run release <patch|minor|major|X.Y.Z>` releases `@isnifer/xct` and `@isnifer/vitest-xcode` in lockstep (pass
`--dry-run` to preview): it bumps both `package.json` files and `README.md`, updates `bun.lock`, runs all checks and
integration tests, commits and tags `v<version>`, pushes to GitHub, creates the GitHub release (whose workflow builds
and attaches the macOS binaries), and runs `bun run publish:npm` (`latest` for a release, `next` for a pre-release).
`@isnifer/xct` is the `xct` launcher and `defineConfig` with the types of the configuration printed out in full;
`@isnifer/xct-darwin-arm64` and `@isnifer/xct-darwin-x64` hold the binary for their CPU; `@isnifer/vitest-xcode` is
the Vitest plugin and custom pool with separate Node.js and Bun builds.

## License

[MIT](LICENSE)
