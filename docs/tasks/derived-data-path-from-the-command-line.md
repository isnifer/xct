---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-20
area: packages/infrastructure
---

# A `-derivedDataPath` after `--` or in `xcodebuildArgs` wins over xct's build folder

`XcodebuildTestRunner.prepare` always passes `-derivedDataPath <caches>/<project>/DerivedData[-N]`, and the
`xcodebuildArgs` of the run and the arguments after `--` come after it. With `xct -- -derivedDataPath /tmp/dd` the build
fails at once: `BUILD FAILED … option '-derivedDataPath' may only be provided once` (exit 2, seen with xct 0.19.0 on the
Sample fixture). The Swift xct passed its own build folder only when neither named one.

## Acceptance criteria

- A `-derivedDataPath` in the run's `xcodebuildArgs` or after `--` is the only one xcodebuild gets, and the run builds
  there.
- Without one, runs keep taking xct's build folders as they do now.
