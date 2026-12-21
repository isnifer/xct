---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-21
area: packages/infrastructure
---

# Another xct never reads the timings of a run half written

`XcodebuildTestRunner` reads `<caches>/<project>/timings/<run>-<device>.json` before a run tests and rewrites it with
`writeFileString` when the run ends; that write empties the file first. Two xct processes on the same run of a project
share the file, so one may read it while the other writes it, get empty or partial JSON and die in `decodeTimings` with
`SchemaError`. Not reproduced: the window is the time of one write.

## Acceptance criteria

- A run reads either the timings an earlier run wrote whole or none, whatever another xct writes meanwhile.
