import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import * as SchemaIssue from 'effect/SchemaIssue'
import XctConfig from '#application/config/XctConfig'
import XctConfigInvalid from '#application/errors/XctConfigInvalid'

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1()
const decode = Schema.decodeUnknownEffect(XctConfig, { errors: 'all', onExcessProperty: 'error' })

/** A configuration as a user wrote it, refused with every problem at once, unknown keys included. */
export default function decodeXctConfig(input: unknown, file: string) {
  return decode(input).pipe(
    Effect.mapError(
      error =>
        new XctConfigInvalid({
          file,
          problems: formatIssue(error.issue).issues.map(({ path, message }) => {
            const where = (path ?? [])
              .map((key, index) =>
                typeof key === 'number' ? `[${key}]` : `${index === 0 ? '' : '.'}${String(key)}`,
              )
              .join('')
            return where === '' ? message : `${where} ${message}`
          }),
        }),
    ),
  )
}
