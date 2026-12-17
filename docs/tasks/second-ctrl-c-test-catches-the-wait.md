---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli
---

# The second Ctrl-C test catches xct waiting for xcodebuild

A second Ctrl-C quit only once xcodebuild had cancelled its tests, about 31 seconds on the Sample fixture's `slow` run, when xct runs from a shell; `startXcodebuild` now sends SIGINT without waiting and kills xcodebuild one second after the scope closes. The integration test `quits at once on a second Ctrl-C, with no report` passes with and without that fix, so it does not drive the case: the difference between its run and a shell's is not found yet.

## Acceptance criteria

- The test fails with `startXcodebuild.ts` as it was before the fix and passes with it.
