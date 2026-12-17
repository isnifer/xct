import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import * as Schema from 'effect/Schema'
import * as SchemaGetter from 'effect/SchemaGetter'

/**
 * `file:///…/Broken.swift#StartingLineNumber=0&StartingColumnNumber=25&…`: the place an error points at, its line and
 * column counted from 0.
 */
const locationOf = (sourceURL: string) => {
  const url = URL.parse(sourceURL)
  const position = new URLSearchParams(url?.hash.slice(1))
  const line = position.get('StartingLineNumber')
  const column = position.get('StartingColumnNumber')

  return url !== null && url.pathname !== '' && line !== null
    ? SourceLocation.make({
        file: decodeURIComponent(url.pathname),
        line: Number(line) + 1,
        column: column === null ? null : Number(column) + 1,
      })
    : null
}

const BuildIssue = Schema.Struct({
  message: Schema.NonEmptyString,
  sourceURL: Schema.optionalKey(
    Schema.String.check(
      Schema.makeFilter(
        url => locationOf(url) !== null || 'a source URL names its file and starting line',
      ),
    ),
  ),
})

/** The errors of a failed build as `xcresulttool get build-results` gives them. */
const BuildErrors = Schema.Struct({ errors: Schema.Array(BuildIssue) }).pipe(
  Schema.decodeTo(Schema.Array(Issue), {
    decode: SchemaGetter.transform(({ errors }) =>
      errors.map(({ message, sourceURL }) =>
        Issue.make({ message, location: sourceURL === undefined ? null : locationOf(sourceURL) }),
      ),
    ),
    encode: SchemaGetter.forbidden(() => 'xct never writes a result bundle'),
  }),
)

export default BuildErrors
