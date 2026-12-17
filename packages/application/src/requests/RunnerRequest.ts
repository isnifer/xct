import XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

/** What the test runner builds and tests: a scheme of a project, workspace or package, on one device. */
export default class RunnerRequest extends Schema.Class<
  RunnerRequest,
  Brand.Brand<'RunnerRequest'>
>('RunnerRequest')({
  name: Schema.NonEmptyString,
  /** The directory of the configuration: the project whose artifacts xct keeps together. */
  root: Schema.NonEmptyString,
  /** The folder of the run's logs and result bundles among the project's artifacts: `unit-mac`. */
  folder: Schema.NonEmptyString,
  /** Where xcodebuild runs: the directory of the configuration, or of the Swift package the run tests. */
  directory: Schema.NonEmptyString,
  container: Schema.NullOr(XcodeContainer),
  scheme: Schema.NonEmptyString,
  destination: Schema.NonEmptyString,
  passesWithNoTests: Schema.Boolean,
  iteration: Schema.NullOr(Count),
  /** Arguments xcodebuild takes as they are, when it builds and when it tests. */
  xcodebuildArgs: Schema.Array(Schema.String),
  /** Variables the tests read from their environment. */
  testEnvironment: Schema.Record(Schema.String, Schema.String),
  /** Run a test again until it passes, or until it fails; xcodebuild refuses both at once. */
  rerun: Schema.NullOr(
    Schema.Union([
      Schema.TaggedStruct('RetryOnFailure', { retries: Count }),
      Schema.TaggedStruct('RepeatUntilFailure', { runs: Count }),
    ]),
  ),
}) {}
