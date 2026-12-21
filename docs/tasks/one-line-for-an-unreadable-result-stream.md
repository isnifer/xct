---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-21
area: apps/cli
---

# An unreadable line of the result stream takes one line of the report

When a line of xcodebuild's result stream does not decode, `followTestAttempts` ends the live attempts with
`LiveProgressLost` whose reason is the whole `SchemaError` message, and `apps/cli/src/xct.ts` prints it to standard
error after `xct: the tests are reported when the run ends: `. Seen with xct 0.19.0 when a disk image under xct's caches
filled while the Sample fixture's `slow` run tested: the message spans one line per member of `ResultStreamEvent` that
did not match (`Expected "testFinished"`, `at ["name"]["_value"]`, `Expected "testSuiteFinished"`, …).

## Acceptance criteria

- A result stream line xct cannot read gives one line on standard error saying the tests are reported when the run
  ends, without the schema's issues.
- The schema's issues stay where a person debugging the stream finds them, such as the run's log folder.
