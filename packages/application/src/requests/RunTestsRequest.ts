import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/** Test what the configuration names, as the command line chooses it. */
export default class RunTestsRequest extends Schema.Class<
  RunTestsRequest,
  Brand.Brand<'RunTestsRequest'>
>('RunTestsRequest')(
  Schema.Struct({
    /** The directory xct starts in; the nearest `xct.config.ts` in it or above it is the configuration. */
    start: Schema.NonEmptyString,
    /** The runs to make; none means every run. */
    runs: Schema.Array(Schema.String),
    /** The devices to test on; none means every device of the runs but the physical ones. */
    devices: Schema.Array(Schema.String),
    /** Add the physical devices of the runs when no device is named. */
    physical: Schema.Boolean,
    /** Once this many tests failed, every run stops and no later run starts, as vitest's `--bail`; 0 never stops. */
    bail: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    /** Attempts after a failure for every run, as vitest's `--retry`, instead of each run's `retry`; null keeps each run's. */
    retry: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
    /** Runs of each test until it fails, as xcodebuild's `-run-tests-until-failure`, instead of each run's `retry`; null repeats nothing. */
    repeat: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(2))),
    /** Passes over every chosen run, one after the other, to catch failures that depend on the tests before; null makes one. */
    iterations: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(2))),
    /** Measure the line coverage of every run, also of the runs whose coverage is not enabled. */
    coverage: Schema.Boolean,
    /** Only the tests that failed in the last runs, on the devices where they failed; filters narrow them further. */
    lastFailed: Schema.Boolean,
    /** A run that finds no tests passes instead of failing. */
    passWithNoTests: Schema.Boolean,
    /** Snapshot tests rewrite the references they no longer match. */
    updateSnapshots: Schema.Boolean,
    /** Only the tests whose `Target/Suite/test()` contains one of these; none means every test. */
    filters: Schema.Array(Schema.String),
    /** Enumerate tests before running even without filters or workers, to emit `TestsDiscovered`. */
    enumerateTests: Schema.optionalKey(Schema.Boolean),
    /** Arguments for xcodebuild after the run's own. */
    xcodebuildArgs: Schema.Array(Schema.String),
  }).check(
    Schema.makeFilter(request =>
      request.retry !== null && request.repeat !== null
        ? 'a run retries its failed tests or repeats its tests until they fail, not both'
        : undefined,
    ),
  ),
) {}
