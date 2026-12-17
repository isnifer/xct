---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli
---

# Ctrl-C stops the run and still reports it

## Problem

A run ends as `interrupted`, with the results of the tests that ran, only when the `stop` effect handed to `RunTestsUseCase.execute(request, stop)` completes: the test runner then sends xcodebuild SIGINT and still stops with `RunnerStopped`.

`BunRuntime.runMain` (`NodeRuntime.runMain` in `@effect/platform-node-shared`) interrupts the main fiber on SIGINT and SIGTERM. Under it, Ctrl-C closes the run's scope: xcodebuild still gets SIGINT from the finalizer, but `stop` never completes, no report comes and the process exits with 130.

## Acceptance criteria

- The CLI's entry point is its own `Runtime.makeRunMain`, not `BunRuntime.runMain`.
- The first SIGINT completes `stop`; the run ends with an `interrupted` report of the tests that ran.
- After the first SIGINT the CLI says at once that the run is stopping: xcodebuild takes about 30 seconds to cancel the tests, because the test process is outside its process group.
- A second SIGINT interrupts the main fiber: xct exits at once, and xcodebuild still gets SIGINT from the run's finalizer.
- A test sends the running CLI SIGINT and checks the `interrupted` report; another sends it twice and checks the immediate exit.
