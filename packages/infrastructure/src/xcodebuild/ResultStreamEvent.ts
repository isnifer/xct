import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import * as Schema from 'effect/Schema'
import * as SchemaGetter from 'effect/SchemaGetter'
import XcodeTestStatus from '#infrastructure/XcodeTestStatus'

/** xcodebuild wraps every value of its result stream in `{ "_type": …, "_value": … }`. */
const wrapped = <S extends Schema.Top>(value: S) => Schema.Struct({ _value: value })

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
      testStatus: wrapped(
        Schema.Literals([
          'Success',
          'Failure',
          'Skipped',
          'Expected Failure',
        ] satisfies ReadonlyArray<keyof typeof XcodeTestStatus>),
      ),
    }),
  }),
}).pipe(
  Schema.decodeTo(TestAttempt, {
    decode: SchemaGetter.transform(({ structuredPayload: { test } }) =>
      TestAttempt.make({
        id: TestId.fromIdentifier(targetOf(test.identifierURL._value), test.identifier._value),
        status: XcodeTestStatus[test.testStatus._value],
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

/** A section of the run's log opened; a test's own section names its suite and the test: `Suite/test()`. */
const LogSectionCreated = Schema.Struct({
  name: wrapped(Schema.Literal('logSectionCreated')),
  structuredPayload: Schema.Struct({
    sectionIndex: wrapped(Schema.NonEmptyString),
    head: Schema.Struct({
      suiteName: Schema.optionalKey(wrapped(Schema.NonEmptyString)),
      testName: Schema.optionalKey(wrapped(Schema.NonEmptyString)),
    }),
  }),
}).pipe(
  Schema.decodeTo(
    Schema.Struct({
      _tag: Schema.tag('LogSectionCreated'),
      section: Schema.NonEmptyString,
      test: Schema.NullOr(Schema.NonEmptyString),
    }),
    {
      decode: SchemaGetter.transform(({ structuredPayload: { sectionIndex, head } }) => ({
        _tag: 'LogSectionCreated' as const,
        section: sectionIndex._value,
        test:
          head.suiteName !== undefined && head.testName !== undefined
            ? `${head.suiteName._value}/${head.testName._value}`
            : null,
      })),
      encode: SchemaGetter.forbidden(() => 'xct never writes a result stream'),
    },
  ),
)

/** A message of the run's log in its section: a failure of a test is a `test failure` in the test's section. */
const LogMessageEmitted = Schema.Struct({
  name: wrapped(Schema.Literal('logMessageEmitted')),
  structuredPayload: Schema.Struct({
    sectionIndex: wrapped(Schema.NonEmptyString),
    message: Schema.Struct({ type: wrapped(Schema.String), title: wrapped(Schema.String) }),
  }),
}).pipe(
  Schema.decodeTo(
    Schema.Struct({
      _tag: Schema.tag('LogMessageEmitted'),
      section: Schema.NonEmptyString,
      testFailure: Schema.NullOr(Schema.String),
    }),
    {
      decode: SchemaGetter.transform(({ structuredPayload: { sectionIndex, message } }) => ({
        _tag: 'LogMessageEmitted' as const,
        section: sectionIndex._value,
        testFailure: message.type._value === 'test failure' ? message.title._value : null,
      })),
      encode: SchemaGetter.forbidden(() => 'xct never writes a result stream'),
    },
  ),
)

const handled = new Set([
  'testFinished',
  'testSuiteFinished',
  'issueEmitted',
  'logSectionCreated',
  'logMessageEmitted',
])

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
const ResultStreamEvent = Schema.Union([
  TestFinished,
  SuiteFinished,
  IssueEmitted,
  LogSectionCreated,
  LogMessageEmitted,
  Other,
])
type ResultStreamEvent = typeof ResultStreamEvent.Type

export default ResultStreamEvent
