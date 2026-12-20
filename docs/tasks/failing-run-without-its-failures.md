---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-21
area: apps/cli
---

# A failing run once exited with 1 without listing its failures

In one full integration run (`XCT_INTEGRATION=1 bun --bun vitest run`, every test file at once), the first test,
`tests the chosen run, writes each failed test with where it failed, and exits with 1`, got exit status 1 from
`xct --run failing` on the Sample fixture, but no `FAIL` line and no `❯` line in standard output; it took 85 seconds.
The same test passed alone twice and in the next full run, where it took 5 seconds. Its standard output of the failed
run was not kept, so what xct printed instead is not known.

## Acceptance criteria

- What xct printed in that case is known, from a reproduction or from the output kept on a failure.
- A run whose tests failed lists them, or the report says why it cannot.
