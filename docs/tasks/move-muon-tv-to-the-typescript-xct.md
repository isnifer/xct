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

## Steps

1. The scheme of a run that names none: the one scheme of the container, or its one `<Package>-Package` scheme.
2. Simulators: the named simulator of the model and OS, created when missing, booted, set up as the configuration says (keyboard, AutoFill, status bar, appearance, content size, Reduce Motion), tested by its UDID, and shut down when xct booted it.
3. Physical devices, tested by their UDID.
4. Devices test at once, the runs of a device one after another, with one summary of every run at the end.
5. Test filters, and the arguments after `--` for xcodebuild.
6. Workers: clones of the simulator, the tests split over them by their earlier durations, one result of them all.
7. Ctrl-C, as `cli-ctrl-c-stops-the-run.md` says.
8. A line per suite as vitest writes it, and the run's log path under its failures.
9. `xct watch`: run again on every file change, with the keys a, f, u and q.
10. Releases with the binary for arm64 and x86_64 (`ship-the-binary.md`); muon-tv's `mise.toml` takes `github:isnifer/xct`.
11. muon-tv: `xct.config.ts` instead of `xct.config.json`, its `AGENTS.md` names it, and every `mise run test:*` task counts the same tests as the Swift xct on the same commit.

## Acceptance criteria

- muon-tv's `mise.toml` installs the TypeScript xct, and every task it has that calls xct passes with it.
