---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli
---

# The report format is chosen explicitly, never detected

## Problem

The Swift xct switches to the minimal report, only the failures and the counts, when an environment variable says an AI coding agent runs it (`CodingAgent.swift`: `AI_AGENT`, `CLAUDECODE`, `CODEX_THREAD_ID` and others). The same command then prints different output for an agent and for a person, and the agent cannot see the progress it was not told is hidden.

## Decision

2026-12-17: the TypeScript CLI prints the default report unless the command line or the config names another one (`--reporter minimal`). It reads no environment variable that says an AI coding agent runs it and detects no agent to choose the format; this is where it departs from vitest.

## Acceptance criteria

- The same command prints the same report with and without `AI_AGENT`, `CLAUDECODE` or any other agent variable set.
- `--reporter minimal` prints only the failures, the counts and the rerun hint, as the Swift minimal report does.
- No `CodingAgent` port of the Swift detection exists in the TypeScript packages.
