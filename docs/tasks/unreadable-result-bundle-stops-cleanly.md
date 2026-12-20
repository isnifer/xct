---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-20
area: packages/infrastructure
---

# A full disk that breaks what xcodebuild writes stops the run cleanly

Twice, while a small disk image under xct's caches was filled during the Sample fixture's `slow` run, xct 0.19.0 printed
`SchemaError: Expected a valid JSON string` with a stack ending in `RunTestsUseCase.runOne` and exited with 1. The
other runs stopped at a log xct writes, which now ends with `cannot write <file>: ENOSPC: no space left on device` and
exit 74. Which JSON failed to decode is not found yet: the result stream, the test results or the coverage `xcresulttool`
prints, or a file xct reads back are the candidates.

## Acceptance criteria

- Find which JSON xct decoded when it failed, with a repeatable run.
- That failure ends the run with one line naming the file or the tool and what it said, not a defect dump.
