---
type: task
status: IN_PROGRESS # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli, packages
---

# muon-tv tests with the TypeScript xct, not the Swift one

## Decisions

- 2026-12-17: a full test run, and then the Swift xct is dropped.

## Steps

1. A full test run of xct and of muon-tv, then the Swift sources, their CI and their docs leave the repository.

## Acceptance criteria

- muon-tv runs on the TypeScript xct 0.17.0, and the repository holds no Swift xct.
