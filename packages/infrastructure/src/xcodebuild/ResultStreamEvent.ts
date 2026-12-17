import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import type TestStatus from '@xct/domain/value-objects/TestStatus'
import * as Duration from 'effect/Duration'
import * as Schema from 'effect/Schema'
import * as SchemaGetter from 'effect/SchemaGetter'

/** xcodebuild wraps every value of its result stream in `{ "_type": …, "_value": … }`. */
const wrapped = <S extends Schema.Top>(value: S) => Schema.Struct({ _value: value })

const status = {
  'Success': 'passed',
  'Failure': 'failed',
  'Expected Failure': 'expectedFailure',
  'Skipped': 'skipped',
} as const satisfies Record<string, TestStatus>

/** `test://com.apple.xcode/<container>/<target>/…`: the target is the URL's second path segment. */
const targetOf = (url: string) => new URL(url).pathname.split('/')[2] ?? ''

const TestFinished = Schema.Struct({
  name: wrapped(Schema.Literal('testFinished')),
  structuredPayload: Schema.Struct({
    test: Schema.Struct({
      identifier: wrapped(Schema.NonEmptyString),
      identifierURL: wrapped(
        Schema.String.check(
          Schema.makeFilter(
            url => targetOf(url) !== '' || 'a test URL names its container and target',
          ),
        ),
      ),
      duration: wrapped(Schema.FiniteFromString),
      testStatus: wrapped(Schema.Literals(['Success', 'Failure', 'Skipped', 'Expected Failure'])),
    }),
  }),
}).pipe(
  Schema.decodeTo(TestAttempt, {
    decode: SchemaGetter.transform(({ structuredPayload: { test } }) =>
      TestAttempt.make({
        id: TestId.fromIdentifier(targetOf(test.identifierURL._value), test.identifier._value),
        status: status[test.testStatus._value],
        duration: Duration.seconds(test.duration._value),
      }),
    ),
    encode: SchemaGetter.forbidden(() => 'xct never writes a result stream'),
  }),
)

const SuiteFinished = Schema.Struct({
  name: wrapped(Schema.Literal('testSuiteFinished')),
  structuredPayload: Schema.Struct({
    testIdentifier: Schema.Struct({ identifier: wrapped(Schema.NonEmptyString) }),
  }),
})

const IssueEmitted = Schema.Struct({
  name: wrapped(Schema.Literal('issueEmitted')),
  structuredPayload: Schema.Struct({
    issue: Schema.Struct({
      message: wrapped(Schema.NonEmptyString),
      testCaseName: wrapped(Schema.NonEmptyString),
    }),
  }),
})

const handled = new Set(['testFinished', 'testSuiteFinished', 'issueEmitted'])

/** Any other event of the stream: xct does not read it. */
const Other = Schema.Struct({
  name: wrapped(
    Schema.String.check(
      Schema.makeFilter(name => !handled.has(name) || `${name} is read by its own schema`),
    ),
  ),
})

/**
 * One event of xcodebuild's result stream (`-resultStreamPath`): a finished test becomes its `TestAttempt`, the other
 * events stay as xcodebuild writes them. Apple does not document the format: the schema names exactly the fields xct
 * reads, so a change in them is a decode error, not a wrong report.
 */
const ResultStreamEvent = Schema.Union([TestFinished, SuiteFinished, IssueEmitted, Other])
type ResultStreamEvent = typeof ResultStreamEvent.Type

export default ResultStreamEvent
