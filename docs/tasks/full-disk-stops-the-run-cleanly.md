---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-18
area: packages/application, apps/cli
---

# A full disk stops the run cleanly

When the disk filled up during muon-tv's `mise run test`, a log write in `RunTestsUseCase.runOne` failed with `PlatformError: Unknown: FileSystem.writeAll (30)` (cause `ENOSPC: no space left on device, write`). xct printed the defect with its stack and exited, and the `xcodebuild test-without-building` processes of the run that was still testing kept running without it.

## Acceptance criteria

- A failed write of a log or an artifact ends the run with one line that names the file and the reason (no space left on the device), not a defect dump.
- No xcodebuild that xct started outlives xct, however xct ends.
- Integration tests drive both, for example by writing into a directory that refuses writes.
