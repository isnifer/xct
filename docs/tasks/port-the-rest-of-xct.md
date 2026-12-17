---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: packages/application, apps/cli
---

# Port what the Swift xct does and the TypeScript one refuses

## Problem

`RunTestsUseCase` refuses with `NotPortedYet`, before anything runs, a configuration that asks for:

- testing on simulators (boot, settings, status bar, destination by UDID);
- testing on physical devices;
- finding the scheme of a run that names none (`Schemes.detect`: the one scheme, or the one `<Package>-Package` scheme);
- workers (`Shards`: splitting the tests over clones of a simulator, or parallel testing on a Mac);
- coverage (`-enableCodeCoverage`, the line threshold, the targets).

The command line, `apps/cli/src/xct.ts`, has `--run`, `--device`, `--physical` and `--pass-with-no-tests`, and writes a line per test as it finishes. It does not yet have:

- the filters and the arguments after `--` for xcodebuild;
- `--bail`, `--retry`, `--repeat`, `--iterations`, `--last-failed`, `--update`, `--coverage`;
- a line per suite as vitest writes it, with the failed and slow tests under it, and the counts so far on a long run;
- the run's log path under its failures;
- the subcommands `watch`, `list`, `sim`, `doctor` and `init`.

## Acceptance criteria

- Each of these runs as the Swift xct runs it, and its `NotPortedYet` refusal and test are removed.
- The command line takes every option and subcommand the Swift one takes.
- The task is deleted when the last refusal is gone.
