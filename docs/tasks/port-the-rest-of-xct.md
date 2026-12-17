---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: packages/application
---

# Port what the Swift xct does and the TypeScript one refuses

## Problem

`RunTestsUseCase` refuses with `NotPortedYet`, before anything runs, a configuration that asks for:

- testing on simulators (boot, settings, status bar, destination by UDID);
- testing on physical devices;
- finding the scheme of a run that names none (`Schemes.detect`: the one scheme, or the one `<Package>-Package` scheme);
- workers (`Shards`: splitting the tests over clones of a simulator, or parallel testing on a Mac);
- coverage (`-enableCodeCoverage`, the line threshold, the targets).

## Acceptance criteria

- Each of these runs as the Swift xct runs it, and its `NotPortedYet` refusal and test are removed.
- The task is deleted when the last refusal is gone.
