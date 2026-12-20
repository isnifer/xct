import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import ConfigName from '#application/config/ConfigName'

const withSuffix = (suffix: string, what: string) =>
  Schema.String.check(
    Schema.makeFilter(path => path.endsWith(suffix) || `"${path}" is not ${what}`),
  )

/** A scheme to test, on which devices, and how. */
const TestRun = Schema.Struct({
  name: ConfigName,
  project: Schema.optionalKey(withSuffix('.xcodeproj', 'an .xcodeproj')),
  workspace: Schema.optionalKey(withSuffix('.xcworkspace', 'an .xcworkspace')),
  /** The directory of a Swift package; xcodebuild runs there. */
  package: Schema.optionalKey(Schema.NonEmptyString),
  scheme: Schema.optionalKey(Schema.NonEmptyString),
  /** Names of `macs`, `simulators` or `physicalDevices`. */
  devices: Schema.Array(Schema.String),
  xcodebuildArgs: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([])),
  ),
  /** Variables the tests read from their environment. */
  testEnvironment: Schema.Record(Schema.String, Schema.String)
    .check(
      Schema.makeFilter(variables =>
        Object.keys(variables)
          .filter(name => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
          .map(name => ({
            path: [name],
            issue:
              'is not a variable name: letters, digits and underscores, not starting with a digit',
          })),
      ),
    )
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
  /** Milliseconds after which a passing test shows as slow; vitest's default. */
  slowTestThreshold: Schema.Int.check(Schema.isGreaterThan(0)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(300)),
  ),
  /** Attempts after a failure; a test that passes on one is flaky, not failed. */
  retry: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(0)),
  ),
  /** Copies of each simulator that test at once, each with its share of the suites. */
  workers: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(1)),
  ),
  coverage: Schema.Struct({
    /** Measure on every run, not only with `--coverage`. */
    enabled: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
    /** The minimum percent of covered lines; below it the run fails, when every chosen test ran. */
    lines: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 }))),
    /** The targets measured; by default every target that is not a test target. */
    targets: Schema.optionalKey(Schema.Array(Schema.NonEmptyString).check(Schema.isMinLength(1))),
  }).pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
}).check(
  Schema.makeFilter(run => {
    const containers = (['project', 'workspace', 'package'] as const).filter(
      key => run[key] !== undefined,
    )
    return (
      containers.length <= 1
      || `takes one of project, workspace and package, not ${containers.join(' and ')}`
    )
  }),
)

export default TestRun
