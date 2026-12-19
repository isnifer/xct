---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli
---

# The second Ctrl-C test catches xct waiting for xcodebuild

A second Ctrl-C quit only once xcodebuild had cancelled its tests, about 31 seconds on the Sample fixture's `slow` run, when xct runs from a shell; `startXcodebuild` now sends SIGINT without waiting and kills xcodebuild one second after the scope closes. The integration test `quits at once on a second Ctrl-C, with no report` runs the Sample fixture's `slow-to-stop` run, whose test ignores SIGINT, so one Ctrl-C takes about 34 seconds to stop it, and fails when xct ignores the second Ctrl-C. It still passes with `startXcodebuild.ts` as it was before that fix: the difference between its run and a shell's is not found yet.

## Acceptance criteria

- The test fails with `startXcodebuild.ts` as it was before the fix and passes with it.
