---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: packages/application, apps/cli
---

# Port what the Swift xct does and the TypeScript one refuses

The Swift xct is in the history at tag `v0.16.3`: `Sources/` and its tests in `Tests/`.

## Problem

`RunTestsUseCase` refuses with `NotPortedYet`, before anything runs, a configuration that asks for coverage (`-enableCodeCoverage`, the line threshold, the targets).

The command line, `apps/cli/src/xct.ts`, has the filters, the arguments after `--` for xcodebuild, `--run`, `--device`, `--physical` and `--pass-with-no-tests`, `--reporter default|verbose`, a line per suite with its failed and slow tests, and the counts so far on a long run. It does not yet have:

- `--bail`, `--retry`, `--repeat`, `--iterations`, `--last-failed`, `--update`, `--coverage`;
- the snapshots swift-snapshot-testing writes: a test that records one counts as passed, and the Snapshots line;
- the subcommands `list`, `doctor` and `init`;
- the run's state on the terminal's tab in Rex's Program Status Protocol (OSC 7501), as the Swift xct reports it.

## Acceptance criteria

- Each of these runs as the Swift xct runs it, and its `NotPortedYet` refusal and test are removed.
- The command line takes every option and subcommand the Swift one takes.
- The task is deleted when the last refusal is gone.
