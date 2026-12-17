# How it works

For each run and device xct asks xcodebuild and xcresulttool, as Xcode itself would:

1. `xcodebuild build-for-testing` with a result bundle; build errors come from `xcresulttool get build-results`.
2. With filters: `xcodebuild test-without-building -enumerate-tests`, then an `-only-testing` for each matching test.
3. `xcodebuild test-without-building` with a result bundle and a result stream, once per worker with its suites as
   `-only-testing`; `xcresulttool merge` joins the workers' bundles. The suite lines come from the result stream; the
   final report and the exit status come from `xcresulttool get test-results tests`, whose JSON schema Apple documents
   and versions.

## Logs and attachments

The xcodebuild logs and the result bundles of the last run of each run and device live in
`~/Library/Caches/xct/<project>/<run>-<device>/`. What Xcode attached to the failed tests (screenshots, screen
recordings, element descriptions, the crash log of a runner that crashed) is exported into its `attachments/`, and each
file shows as an `attachment:` line under its failure. UI snapshots open only in Xcode, from the `.xcresult`.

## Several xct at once

Two agents or terminals can run xct on one Mac at the same time. Each xct holds its simulators and its build folder until
it exits:

- A simulator another xct holds is in use: xct takes a copy of it, the same simulator with a number after its name
  (`App iPad 2`), created the first time and reused later. A copy has only the settings of `xct.config.ts`: keep every
  setting the tests depend on there, none set by hand.
- Each project builds in a folder of xct's caches; one xct running next to another builds in a second folder, reused
  later.

Before it boots a simulator, xct deletes the wallpaper snapshots iOS keeps for every boot and never drops
(`scratch/SnapshotCache.cachedb` in the simulator's `PRBPosterExtensionDataStore`): run after run they grow to gigabytes
per simulator. The wallpaper draws afresh.

## Known limits

- A parameterized Swift Testing test counts once or once per argument, depending on the Xcode version.
- What xct 0.16, written in Swift, also did is not in 0.17 yet: `coverage`, `--bail`, `--retry`, `--repeat`,
  `--last-failed`, `-u`, and the `list`, `doctor` and `init` subcommands.
