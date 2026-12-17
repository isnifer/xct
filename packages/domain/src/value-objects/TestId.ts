import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

/**
 * A test as xcodebuild names it: `Target/Suite/Nested/test()`, the form `-only-testing:` takes and `--last-failed`
 * stores. A Swift Testing function outside any suite has no suite path: `Target/test()`.
 */
export default class TestId extends Schema.Class<TestId, Brand.Brand<'TestId'>>('TestId')({
  target: Schema.NonEmptyString,
  suite: Schema.Array(Schema.NonEmptyString),
  name: Schema.NonEmptyString,
}) {
  /** `identifier` is the test's path inside its target as the result bundle gives it: `Suite/Nested/test()`. */
  static fromIdentifier(target: string, identifier: string): TestId {
    const path = identifier.split('/')
    const name = path.pop() ?? ''

    return TestId.make({ target, suite: path, name })
  }

  toString(): string {
    return [this.target, ...this.suite, this.name].join('/')
  }
}
