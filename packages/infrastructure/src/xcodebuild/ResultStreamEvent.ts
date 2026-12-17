import * as Schema from 'effect/Schema'

/** xcodebuild wraps every value of its result stream in `{ "_type": …, "_value": … }`. */
const wrapped = <S extends Schema.Top>(value: S) => Schema.Struct({ _value: value })

const TestFinished = Schema.Struct({
  name: wrapped(Schema.Literal('testFinished')),
  structuredPayload: Schema.Struct({
    test: Schema.Struct({
      identifier: wrapped(Schema.NonEmptyString),
      identifierURL: wrapped(Schema.NonEmptyString),
      duration: wrapped(Schema.FiniteFromString),
      testStatus: wrapped(Schema.Literals(['Success', 'Failure', 'Skipped', 'Expected Failure'])),
    }),
  }),
})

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
 * One event of xcodebuild's result stream (`-resultStreamPath`), as xcodebuild writes it. Apple does not document the
 * format: the schema names exactly the fields xct reads, so a change in them is a decode error, not a wrong report.
 */
const ResultStreamEvent = Schema.Union([TestFinished, SuiteFinished, IssueEmitted, Other])
type ResultStreamEvent = typeof ResultStreamEvent.Type

export default ResultStreamEvent
