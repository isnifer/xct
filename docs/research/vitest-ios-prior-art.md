---
date: 2026-12-21
question: Have people built plugins or integrations for Vitest that run iOS tests (or any Apple, Xcode, Swift, or native mobile tests), and what prior art outside Vitest solves the problem xct solves?
method: Documentation review only. READMEs, source files on GitHub, npm registry metadata, Vitest docs and the type definitions of the installed vitest 5.1.2. Nothing was installed, built or run.
---

# Vitest and iOS: prior art

Star counts, push dates and npm weekly downloads come from the GitHub REST API (`repos/<owner>/<repo>`) and
`api.npmjs.org/downloads/point/last-week/<pkg>`, both read on 2026-12-21.

## Summary

**No for Swift. Yes for JavaScript.** No public Vitest plugin, pool, runner or reporter runs XCTest or Swift Testing
through `xcodebuild`, `swift test` or `xcrun xctest`. Several Vitest integrations do run on an iOS Simulator, and some
on a device, but they all run **JavaScript** tests inside a JS engine embedded in an iOS app. Each one picks the
simulator with `simctl`:

- [vitest-pool-react-native](https://github.com/rexxars/vitest-pool-react-native): a custom pool. It runs a library's
  Vitest tests in Hermes inside a React Native host app on the iOS Simulator.
- [vitest-mobile](https://github.com/phantom/vitest-mobile): a custom pool plus a plugin. It runs React Native
  component tests in a harness app on the simulator.
- [@nativescript/unit-test-runner](https://github.com/NativeScript/nativescript-unit-test-runner) v5: a custom pool. It
  runs Vitest specs inside the NativeScript runtime on the iOS Simulator, visionOS, or a device.
- Vitest-in-Node suites that drive a real simulator from outside, through XCUITest-based agents:
  [thumbjar](https://github.com/portabletext/thumbjar) (Appium XCUITest and Safari),
  [expo-vitest](https://github.com/kat-tax/expo-vitest) device tests, and
  [mobile-test](https://github.com/dannyhw/mobile-test).
- [`@wdio/vitest-framework`](https://webdriver.io/docs/frameworks#using-vitest): runs Vitest-syntax specs under the
  WebdriverIO testrunner, which can start Appium.

No Vitest browser provider targets iOS Safari. Playwright's `webkit` is not Safari. The WebdriverIO provider documents
desktop browsers only.

The closest prior art to xct sits outside Vitest:

- [gxcui](https://github.com/shamanec/gxcui) runs nearly the same `xcodebuild` / `xcresulttool` pipeline.
- [xcbeautify](https://github.com/cpisciotta/xcbeautify) and [xcpretty](https://github.com/xcpretty/xcpretty) format
  the log.
- [Bluepill](https://github.com/MobileNativeFoundation/bluepill) and
  [xctestrunner](https://github.com/google/xctestrunner) run tests on several simulators or on devices.

The Vitest team has said publicly that custom pools could be the abstraction for "running test cases in non-Node
environments" ([AriPerkkio, discussion #10160](https://github.com/vitest-dev/vitest/discussions/10160#discussioncomment-16632099)).
Nobody has applied that idea to Swift.

## Vitest + native iOS

These projects really execute on iOS. In all of them the code under test is JavaScript.

| Project | What it does (from source / README) | Runs on iOS? | Maintenance | Relevance to xct |
| --- | --- | --- | --- | --- |
| [rexxars/vitest-pool-react-native](https://github.com/rexxars/vitest-pool-react-native) ([npm](https://www.npmjs.com/package/vitest-pool-react-native)) | `iosPool()` / `androidPool()` return a `PoolRunnerInitializer` ([src/index.ts](https://github.com/rexxars/vitest-pool-react-native/blob/main/src/index.ts)). `NativeWorker implements PoolWorker` answers Vitest's `start` / `run` / `collect` / `stop` / `cancel` requests itself, in Node. For each test file it bundles the file with Metro, launches a fresh app process, and reports back through `createMethodsRPC(project)` ([src/worker.ts](https://github.com/rexxars/vitest-pool-react-native/blob/main/src/worker.ts)). It manages simulators with `xcrun simctl` (`list`, `bootstatus`, `get_app_container`, `shutdown`) ([src/simulator.ts](https://github.com/rexxars/vitest-pool-react-native/blob/main/src/simulator.ts)). Out of scope per the README: `vi`, snapshots, coverage and UI automation ([README](https://github.com/rexxars/vitest-pool-react-native#what-runs-where)). | Yes. Hermes in an RN host app on the iOS Simulator, or an Android device. | ★0. Last commit 2026-11-20. npm 2.1.1 (2026-11-20), 62/week. Peer `vitest` 5.0.x or 5.1.x. The README still says "until the first npm release". | **Closest architectural template.** A host-side `PoolWorker` that spawns no Node worker, drives `simctl`, and feeds results to Vitest over RPC. An xcodebuild pool would have the same shape. |
| [phantom/vitest-mobile](https://github.com/phantom/vitest-mobile) ([npm](https://www.npmjs.com/package/vitest-mobile); the npm `repository` field is `pzuraq/vitest-mobile`, which redirects here) | `nativePlugin({platform})` installs a custom pool named `native` ([src/node/index.ts](https://github.com/phantom/vitest-mobile/blob/main/packages/vitest-mobile/src/node/index.ts)). In Node, `NativePoolWorker` runs Metro, a WebSocket server and a device driver (`device/ios.ts`). In the RN harness app, `vitest/worker.init()` runs `@vitest/runner` inside Hermes. It forces `isolate=false` and `maxWorkers=1` ([architecture.md](https://github.com/phantom/vitest-mobile/blob/main/packages/vitest-mobile/docs/architecture.md)). Prerequisites: Xcode ≥ 15 for `xcrun simctl`, Vitest ^4.0, RN ≥ 0.81.5 on the New Architecture ([README](https://github.com/phantom/vitest-mobile#prerequisites)). | Yes. Real native views and touches in the simulator or emulator. | ★30. Last commit 2026-05-22. npm 0.4.3 (2026-05-22), 71,142/week. Announced in [vitest discussion #10160](https://github.com/vitest-dev/vitest/discussions/10160). | Same pool pattern, except the Vitest runtime itself runs on the device. That is not possible for Swift. |
| [NativeScript/nativescript-unit-test-runner](https://github.com/NativeScript/nativescript-unit-test-runner) ([npm `@nativescript/unit-test-runner`](https://www.npmjs.com/package/@nativescript/unit-test-runner)) | v5 is a rewrite away from Karma. A Vitest plugin installs a custom pool that forwards Vitest's worker protocol over a WebSocket bridge. It launches the app with `ns run <platform>`, and specs run on the UI thread inside the device's JS runtime. Reporters, `--ui` and Istanbul coverage work. Watch mode, `vi.fn` and snapshots are "planned" ([README](https://github.com/NativeScript/nativescript-unit-test-runner#how-it-works)). The README credits the bridge design to `@cross-code/vitest-ns` ([listepo/cross-code](https://github.com/listepo/cross-code)). That package is not on npm today: the registry returns "not found". | Yes. iOS and visionOS simulators, plus physical iOS devices given a LAN URL ([README](https://github.com/NativeScript/nativescript-unit-test-runner#devices-and-networking)). | ★14. Last commit 2026-12-07. npm 5.0.0 (2026-08-27), 4,381/week. Peer `vitest` ~4.1.0. | Official framework adoption of the custom-pool approach. No watch mode yet. |
| [portabletext/thumbjar](https://github.com/portabletext/thumbjar) ([npm](https://www.npmjs.com/package/thumbjar)) | `jarProject({device:'ios'})` adds a Vitest project. Tests stay in Node and type on the real iOS keyboard. They go through an Appium XCUITest server (WebDriverAgent) and read the page in Safari over WebDriver ([README](https://github.com/portabletext/thumbjar#how-it-works)). | Yes. iOS Simulator, iPhone or one iPad model. | ★1. Last commit 2026-12-21. npm 2.4.1, 8,692/week. Peer `vitest` ^5.0.5. | Drives the simulator from Vitest in Node, through XCUITest. It runs no XCTest bundles of its own. |
| [kat-tax/expo-vitest](https://github.com/kat-tax/expo-vitest) ([npm](https://www.npmjs.com/package/expo-vitest)) | Two modes. Unit tests render in Node. Device tests drive an installed build through agent-device's daemon and "its own runner" on the simulator ([docs/platforms.md](https://github.com/kat-tax/expo-vitest/blob/main/docs/platforms.md#ios)). | Device tests: yes, on the iOS Simulator. Unit tests: no. | ★1. Last commit 2026-10-19. npm 0.2.1, 99/week. | E2E over Vitest. Not a test-bundle runner. |
| [dannyhw/mobile-test](https://github.com/dannyhw/mobile-test) ([npm](https://www.npmjs.com/package/mobile-test)) | "Vitest as the test runner". Uses agent-device, which "installs its own XCTest runner on iOS simulators" ([README](https://github.com/dannyhw/mobile-test)). | Yes, on the simulator. | ★22. Last commit 2026-09-06. npm 0.0.2, 23/week. Described as "early-stage". | E2E over Vitest. |
| [`@wdio/vitest-framework`](https://webdriver.io/docs/frameworks#using-vitest) ([npm](https://www.npmjs.com/package/@wdio/vitest-framework), [source](https://github.com/webdriverio/webdriverio/tree/main/packages/wdio-vitest-framework)) | The WDIO testrunner runs Vitest-syntax specs, and "Vitest schedules the tests". Worker services, "for example … Appium", are initialized as in the WDIO runner. Not supported yet: `--watch` and multiremote ([docs](https://webdriver.io/docs/frameworks#using-vitest)). | Possible through Appium's XCUITest driver ([webdriver.io mobile](https://webdriver.io/docs/platforms/mobile)). The docs show only browser capabilities. | npm 10.2.0, first published 2026-11-04, 613/week. | Vitest as a spec format under another runner. |
| [`@efffrida/vitest-pool`](https://github.com/leonitousconforti/efffrida/tree/main/packages/vitest-pool) ([npm](https://www.npmjs.com/package/@efffrida/vitest-pool)) | A pool that compiles each test file into a Frida agent and runs it inside a target process ([README](https://github.com/leonitousconforti/efffrida/blob/main/packages/vitest-pool/README.md)). The device schema accepts `local`, `usb`, `remote` and `android-emulator` ([FridaDevice.ts](https://github.com/leonitousconforti/efffrida/blob/main/packages/frida-tools/src/FridaDevice.ts)). It requires patching vitest's chunk. | Not claimed for iOS. The README example spawns a local process. | ★3. npm 0.0.61, 827/week. | A non-Node runtime reached through a pool. Not Apple tooling. |

## Vitest + mobile (JS-only)

These run JavaScript in Node with the native layer mocked. Nothing executes on iOS.

| Project | What it does | Runs on iOS? | Maintenance |
| --- | --- | --- | --- |
| [danfry1/vitest-native](https://github.com/danfry1/vitest-native) ([npm](https://www.npmjs.com/package/vitest-native)) | A Vitest plugin. It runs React Native's real JS, and "only the native modules and native host components are mocked" ([README](https://github.com/danfry1/vitest-native/blob/main/packages/vitest-native/README.md)). | No. | ★68. Last commit 2026-12-15. npm 0.16.1, 110,589/week. |
| [wojtekmaj/vitest-react-native](https://github.com/wojtekmaj/vitest-react-native) ([npm `@wojtekmaj/vitest-react-native`](https://www.npmjs.com/package/@wojtekmaj/vitest-react-native)) | Transforms with RN's Babel preset and uses RN's official Jest mocks "in Node.js" ([README](https://github.com/wojtekmaj/vitest-react-native)). | No. | ★3. npm 1.1.1, 1,711/week. |
| [srsholmes/vitest-react-native](https://github.com/srsholmes/vitest-react-native) ([npm `@srsholmes/vitest-react-native`](https://www.npmjs.com/package/@srsholmes/vitest-react-native)) | "No emulator or device required". A fork of sheremet-va's original ([README](https://github.com/srsholmes/vitest-react-native)). | No. | ★17. npm 0.3.0, 5,257/week. |
| [vitest-community/vitest-react-native](https://github.com/vitest-community/vitest-react-native) ([npm `vitest-react-native`](https://www.npmjs.com/package/vitest-react-native)) | The original plugin, marked WIP ([README](https://github.com/vitest-community/vitest-react-native)). | No. | ★80. Last push 2024-01-30. npm 0.1.5 (2024-01-30), 13,476/week. Stale. |
| [expo-vitest](https://github.com/kat-tax/expo-vitest) unit mode | One Vitest project per platform. Files are picked by `.ios.tsx` and similar suffixes and rendered in Node ([README](https://github.com/kat-tax/expo-vitest#which-tests-run-where)). | No. Device mode is covered above. | See above. |
| [@ng-native/testing](https://github.com/coralogix/ng-native) | Listed in [awesome-vitest](https://github.com/porada/awesome-vitest) as "Test Angular Native components in Node.js". | No. | Repo ★686 (moved from `ng-native/ng-native` to `coralogix/ng-native`). |
| Lynx: [`@lynx-js/react/testing-library`](https://lynxjs.org/react/reactlynx-testing-library) | Vitest plugin and environment. `LynxTestingEnv` is "a pure-JavaScript implementation of the Lynx Spec" ([API](https://lynxjs.org/api/reactlynx-testing-library/class.lynxtestingenv)). | No. | Part of [lynx-stack](https://github.com/lynx-family/lynx-stack). |

These adjacent mobile tools do not use Vitest as their runner:

- [Detox](https://wix.github.io/Detox/docs/config/testRunner) "is not a test runner". Its official integration is
  Jest.
- [React Native Harness](https://github.com/callstackincubator/react-native-harness) has "Jest-style tests in real
  native environments". The repo ships a `packages/jest` integration and `platform-ios` with a `coverage-ios` package.
  ★340, npm 1.7.0, 78,960/week.
- [Tapsmith](https://github.com/tapsmith/tapsmith) has its own runner over XCUITest. Test files end in `.tapsmith.ts`
  "so your Jest or Vitest run leaves them alone".
- [Maestro](https://github.com/mobile-dev-inc/Maestro) uses YAML flows with its own CLI.

The npm search for "vitest capacitor" found no integration.

## Browser mode on iOS Safari

Nothing found targets iOS Safari or an iOS Simulator from Vitest Browser Mode.

- **Playwright provider, `webkit`.** Playwright's WebKit is built from WebKit main. "Playwright doesn't work with the
  branded version of Safari since it relies on patches" ([Playwright Browsers](https://playwright.dev/docs/browsers#webkit)).
  Mobile device presets such as `devices['iPhone 12']` set the viewport, user agent and touch on that WebKit build
  ([Emulation](https://playwright.dev/docs/emulation)).
  Open issue [#9383](https://github.com/vitest-dev/vitest/issues/9383) asks for Playwright device descriptors in Vitest.
  That is still emulation. **Not iOS.**
- **WebdriverIO provider** ([docs](https://vitest.dev/config/browser/webdriverio), community-maintained in
  [vitest-community/vitest-webdriverio](https://github.com/vitest-community/vitest-webdriverio), ★5). It accepts
  `remote()` capabilities but ignores `capabilities.browserName` in favour of `instances[].browser`. Bug
  [#9244](https://github.com/vitest-dev/vitest/issues/9244) shows Safari on macOS in use. In principle Appium can
  automate iOS Safari on simulators and devices
  ([appium-safari-driver](https://appium.github.io/appium-safari-driver/v5/guides/non-macos)). No Vitest doc, issue
  or public repo was found that connects the provider to Appium's iOS Safari. **Not shown to run on iOS.**
- **Custom provider API.** It exists (`openPage`, `getCommandsContext`, `close`) and is marked "highly experimental"
  ([browser.provider](https://vitest.dev/config/browser/provider#custom-provider)). No iOS implementation was found.
- **Outside Browser Mode,** [thumbjar](https://github.com/portabletext/thumbjar) does reach Safari on the iOS Simulator.
  It goes over Appium WebDriver from Vitest tests running in Node.

## Non-Vitest prior art (the same job as xct)

| Project | What it does | Runs on iOS? | Maintenance | Relevance |
| --- | --- | --- | --- | --- |
| [shamanec/gxcui](https://github.com/shamanec/gxcui) (Go) | Builds the test bundle once, asks `xcodebuild -enumerate-tests`, splits tests into batches across booted simulators, merges result bundles, and writes JUnit and HTML reports. It records each test's duration to balance the next run, and it depends on `xcresulttool get test-results` ([README](https://github.com/shamanec/gxcui)). | Yes, on simulators. | ★0. Last push 2026-09-03. | **Nearly the same pipeline as xct** ([how-it-works](../how-it-works.md)): build-for-testing, enumerate, per-worker `-only-testing`, merge, `xcresulttool`, duration-based splitting. No vitest-style console, watch mode or config file. |
| [cpisciotta/xcbeautify](https://github.com/cpisciotta/xcbeautify) (Swift) | Formats a piped `xcodebuild` or `swift test` log. Renderers for GitHub Actions, TeamCity and Azure, plus JUnit output ([README](https://github.com/cpisciotta/xcbeautify)). | Formats logs. Runs nothing. | ★1,567. Release 3.2.1 (2026-04-04). | Log prettifier. xct reads the result stream and `xcresulttool` instead. |
| [xcpretty/xcpretty](https://github.com/xcpretty/xcpretty) (Ruby) | `xcodebuild` log formatter. | Formats logs. | ★4,030. Gem 0.4.1 (2025-03-26). | Legacy predecessor of xcbeautify. |
| [`@expo/xcpretty`](https://www.npmjs.com/package/@expo/xcpretty) | "Parse and format xcodebuild logs" in JS, in the [expo/expo](https://github.com/expo/expo) monorepo. | Formats logs. | npm 4.4.7, 17,777,881/week, mostly as a transitive dependency of Expo. | The only xcodebuild formatter on npm. |
| [MobileNativeFoundation/bluepill](https://github.com/MobileNativeFoundation/bluepill) | Runs iOS tests in parallel on several simulators and packs them into groups ([README](https://github.com/MobileNativeFoundation/bluepill)). | Yes, on simulators. | ★3,201. Release v5.13.0 (2024-01-30). Last push 2024-08-12. | Same goal as xct's `workers`. Stalled. |
| [google/xctestrunner](https://github.com/google/xctestrunner) | Runs prebuilt XCTest or XCUITest bundles on a simulator or a real device ([README](https://github.com/google/xctestrunner)). A `bazel_dep` of `rules_apple` ([MODULE.bazel](https://github.com/bazelbuild/rules_apple/blob/master/MODULE.bazel)). | Yes, on simulators and devices. | ★158. Release 0.2.15 (2021-11-02). | Runner only. No reporting UX. |
| [facebookarchive/xctool](https://github.com/facebookarchive/xctool) | An extension of `xcodebuild` for testing. | Yes, historically. | Archived. Last push 2019-12-11. | Historical. |
| [tuist/tuist](https://github.com/tuist/tuist): `tuist test` / `tuist xcodebuild test` | Selective testing by target hash or recorded coverage ([docs](https://tuist.dev/en/docs/guides/features/selective-testing)). | Yes, through xcodebuild. | ★5,884. Very active. | Overlaps with filtering and caching. Different scope: project generation and a CI service. |
| [fastlane](https://github.com/fastlane/fastlane) `scan` | "The easiest way to run tests of your iOS and Mac app" ([docs](https://docs.fastlane.tools/actions/scan/)). | Yes. | ★42,684. Gem 2.243.0 (2026-12-11). | The established wrapper. Ruby, CI-oriented. |
| [getsentry/MobileBuildMCP](https://github.com/getsentry/MobileBuildMCP) (formerly XcodeBuildMCP; the old repo path redirects) | MCP server and CLI that let agents build and test Apple projects ([README](https://github.com/getsentry/MobileBuildMCP)). | Yes, on simulators, devices and macOS. | ★6,678. Release v2.7.1 (2026-09-23). | Agent-facing test runs. xct ships agent skills too. |
| [a7ex/xcresultparser](https://github.com/a7ex/xcresultparser), [ChargePoint/xcparse](https://github.com/ChargePoint/xcparse) | Parse `.xcresult` into JUnit, Cobertura and other formats, and extract attachments. | Post-processing only. | ★151, release 3.0.0 (2026-11-22). ★426, release 2.3.2 (2024-10-28). | xct uses `xcresulttool` directly. |
| [swiftlang/swift-testing](https://github.com/swiftlang/swift-testing) console output | GSoC 2025 added a hierarchical console reporter with a "FAILED TEST DETAILS" section. It is built on serialized `ABI.EncodedEvent`s so that a separate supervisor process can render the output ([swift.org blog](https://www.swift.org/blog/gsoc-2025-showcase-swift-testing-output/)). | `swift test` only. | ★2,183. Active. | The upstream move toward vitest-like Swift output. An event stream like this could feed a Vitest pool. |
| [bazelbuild/rules_apple](https://github.com/bazelbuild/rules_apple) | `ios_unit_test` and `ios_ui_test` rules. | Yes. | ★602. Active. | Build-system route. No Vitest-style reporter found. |

## Vitest custom pool API

Verified against the [Custom Pool docs](https://vitest.dev/guide/advanced/pool) ("advanced, experimental and very
low-level") and the installed `vitest@5.1.2` typings (`node_modules/vitest/dist/chunks/plugin.d.*.d.ts`,
`dist/node.d.ts`):

- `test.pool` accepts a `PoolRunnerInitializer { name, createPoolWorker(options: PoolOptions): PoolWorker }`.
- `PoolOptions` carries `project`, `method: 'run' | 'collect'`, `env` and `execArgv`.
- `PoolWorker` has `name`, `on`, `off`, `send(WorkerRequest)`, `deserialize`, `start`, `stop` and an optional
  `canReuse(task)`.
- `WorkerRequest` is one of `start`, `run`, `collect`, `stop` or `cancel`. `run` and `collect` carry `context.files`.
- The worker answers with `{__vitest_worker_response__: true, type: 'started' | 'testfileFinished' | 'stopped'}`.
- `vitest/node` exports `createMethodsRPC(project)`, which exposes the reporter RPC: `onQueued`, `onCollected`,
  `onTaskUpdate`, `onUserConsoleLog` and others (`dist/chunks/rpc.d.*.d.ts`).
- `TestRunner.createFileTask` is a static on the `TestRunner` class exported from `vitest`.
- References: Vitest's own fixture builds task trees by hand without executing any JS
  ([custom-pool.ts](https://github.com/vitest-dev/vitest/blob/main/test/e2e/fixtures/custom-pool/pool/custom-pool.ts)).
  [vitest-pool-example](https://github.com/AriPerkkio/vitest-pool-example) is the documented example.
  [`@cloudflare/vitest-plugin`](https://github.com/cloudflare/workers-sdk/tree/main/packages/vitest-plugin) is the
  production non-Node pool: `CloudflarePoolWorker implements PoolWorker` over a Miniflare WebSocket
  ([cloudflare-pool-worker.ts](https://github.com/cloudflare/workers-sdk/blob/main/packages/vitest-plugin/src/pool/cloudflare-pool-worker.ts)).
  `@cloudflare/vitest-pool-workers` (2,783,900/week) is deprecated as "renamed to `@cloudflare/vitest-plugin`"
  (3,792,742/week).

Other non-Node pools that set precedents:

- [vitest-pool-assemblyscript](https://github.com/themattspiral/vitest-pool-assemblyscript): compiles
  **non-JS source** (`*.as.test.ts`) to WASM and reports through Vitest's reporters. ★1, 415/week.
- [vitest-pool-quickjs](https://github.com/tom96da/vitest-pool-quickjs).
- [@bubblydoo/vitest-pool-cdp](https://github.com/bubblydoo/uxp-toolkit/tree/main/packages/vitest-pool-cdp).
- [vitest-plugin-vscode](https://github.com/Darhagonable/vitest-plugin-vscode): boots a VS Code extension host per file.
  Its author filed [#11720](https://github.com/vitest-dev/vitest/issues/11720) asking for warm per-file workers in
  watch mode.

**What a Vitest pool that drives xcodebuild would need:**

1. Follow `vitest-pool-react-native`'s `NativeWorker`. Answer `start`, `run` and `stop` in-process without spawning a
   Node worker. In `start`, run `build-for-testing` once. For each `run`, turn `context.files` into `-only-testing`
   arguments and run `xcodebuild test-without-building`.
2. Make `include` glob the Swift test files, for example `**/*Tests.swift`. Vitest's unit of work is a file, so the
   pool must map each file to its `Target/Suite` identifiers (`-enumerate-tests` gives them). Building
   `File > Suite > Test` tasks and sending `onCollected` and `onTaskUpdate` from the result stream or from
   `xcresulttool get test-results` lets every Vitest reporter, `--ui` and JUnit work unchanged.
3. Swift sources are not in Vite's module graph. Watch reruns need `watchTriggerPatterns` (a pattern plus a
   `testsToRun(file)` mapping) or `forceRerunTriggers`.
4. Simulator lifecycle (boot, settings, clones, shutdown) has to live in the pool and in `pool.close()` /
   `globalSetup`. Vitest's `vi`, `expect`, snapshots and V8 coverage do not apply. The API is experimental, and
   `vitest-pool-react-native` pins `vitest` to 5.0.x or 5.1.x.

## Vitest issues and discussions

- [#10160 Vitest Mobile (React Native)](https://github.com/vitest-dev/vitest/discussions/10160) (Ideas, 2026-04-18).
  It asks whether to upstream a mobile solution. A maintainer welcomed custom pools for non-Node environments.
- [#10271 Viteless Vitest (Engine-Agnostic API)](https://github.com/vitest-dev/vitest/discussions/10271) (2026-05-05).
  A proposed `--engine` contract that decouples Vitest from Vite. It is about JS runtimes and bundlers, not other
  languages.
- [#8561 Expose pool utilities](https://github.com/vitest-dev/vitest/discussions/8561). Closed. A maintainer said the
  pools were being rewritten. The rewrite landed in [#8705](https://github.com/vitest-dev/vitest/pull/8705).
- [#5176 "Can I use this library for Spring Boot API testing?"](https://github.com/vitest-dev/vitest/discussions/5176).
  The only non-JS-target question found. It has no answers.
- [#9383](https://github.com/vitest-dev/vitest/issues/9383) (Playwright mobile emulation), and
  [#11720](https://github.com/vitest-dev/vitest/issues/11720) (custom pool reuse in watch mode, open).

No issue or discussion asks for Swift, Xcode, XCTest or native iOS test execution. See the searches below.

## Empty searches

"Empty" means no project that runs Apple-native or iOS tests through Vitest. Unrelated hits are ignored.

- **GitHub repo search (name, description, topics)**, through `gh search repos`. These returned nothing at all:
  `vitest ios`, `vitest xcode`, `vitest swift`, `vitest simulator`, `vitest xctest`, `vitest simctl`,
  `vitest appium`, `vitest detox`, `vitest maestro`, `vitest nativescript`, `vitest lynx`, `vitest native device`,
  `jest-runner xcodebuild`, `jest runner swift`.
- **GitHub repo search with `in:readme`.** Only unrelated hits for `vitest xcodebuild`, `vitest xctest`,
  `vitest "swift test"`, `vitest reporter swift`, `vitest custom pool`, `jest xctest`.
- **npm registry search** (`registry.npmjs.org/-/v1/search`). Only Vitest core packages or unrelated packages for
  `vitest swift`, `vitest xcode`, `vitest xctest`, `vitest detox`, `vitest maestro`, `vitest capacitor`,
  `vitest lynx`. No Apple tooling for `xctest reporter`, `swift test reporter`. Only `@expo/xcpretty` for
  `xcodebuild reporter` and `xcodebuild test runner`.
- **vitest-dev/vitest issues and PRs** (GraphQL `type:ISSUE`). Only dependency bumps or unrelated issues for `ios`,
  `safari ios`, `simulator`, `appium`, `xcode` (#5409 only), `swift`, `other language`, `non-javascript`.
- **vitest-dev/vitest discussions** (GraphQL `type:DISCUSSION`). No results for `xcode`. Unrelated results for
  `swift` (#4772), `appium` (#1933) and `language`.
- **Web search.** "vitest custom pool xcodebuild swift XCTest" and "vitest custom pool swift OR xcode OR xctest OR
  "swift testing" github" returned only Vitest docs and fixtures. "jest runner that runs XCTest xcodebuild tests npm"
  returned no Jest runner, only gxcui and Apple docs.
- **GitHub code search** returned nothing for `PoolRunnerInitializer xcodebuild`, `PoolRunnerInitializer simctl`,
  `createPoolWorker xcrun`, `createPoolWorker xcodebuild`, `from 'vitest/node' xcodebuild`,
  `"vitest/node" "swift test"`, `browser-webdriverio platformName iOS`, `@vitest/browser appium:deviceName`,
  `vitest webdriverio "appium:automationName"`. **This evidence is weak.** The positive
  control `createPoolWorker NativeWorker`, which exists in rexxars/vitest-pool-react-native, also returned nothing, so
  small repos are not indexed. Further code searches hit the API rate limit.
