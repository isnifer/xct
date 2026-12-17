---
type: task
status: IN_PROGRESS # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli, packages
---

# muon-tv tests with the TypeScript xct, not the Swift one

## Decisions

- 2026-12-17: the TypeScript xct first does what muon-tv uses; full parity with the Swift xct comes after, and the Swift sources stay until then.
- 2026-12-17: muon-tv takes pre-releases `v0.17.0-rc.N` built from the `effect` branch, installed by mise from the release's binaries; `effect` merges into `master` once muon-tv runs on them.
- 2026-12-17: until the last step the slices are checked on the fixtures of xct; muon-tv runs once at the end, at a time agreed beforehand, and its physical Apple TV is checked by its owner.
- 2026-12-17: Rex comes after this plan, as one of the surfaces the runs stream to: the screen of the device and the log.
- 2026-12-17: once muon-tv passes, `effect` merges into `master` and 0.17.0 ships to npm; then Rex panes as the Swift xct has them, a full test run, and the Swift xct is dropped.

## Steps

1. muon-tv runs on `0.17.0-rc.2` and counts the same tests as the Swift xct on every run (1148 on the Mac and the simulators, 16 on the Apple TV). Left: the player UI tests that fail on both xcts in one full run out of one (`PlayerMenuTests` on the Apple TV simulator, `PlayerTests` on iPad or iPhone), and `TrailerTests` on the physical Apple TV, where Cancel of the system's offer to open YouTube holds focus but the test's `hasFocus` query does not see it.

## Acceptance criteria

- muon-tv's `mise.toml` installs the TypeScript xct, and every task it has that calls xct passes with it.
