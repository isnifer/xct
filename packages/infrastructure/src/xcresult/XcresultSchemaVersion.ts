import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import * as SchemaGetter from 'effect/SchemaGetter'
import * as SchemaIssue from 'effect/SchemaIssue'
import * as SemVer from 'effect/SemVer'

/** The first schema version with the source location of a failure; the fields xct reads exist in every version. */
const SOURCE_LOCATIONS_SINCE = SemVer.parseUnsafe('0.3.0')

/** The help wraps its lines anywhere, so it is read as words: `Default schema version: 0.5.0.` */
const findDefaultVersion = (help: string) => {
  const words = help.split(/\s+/)
  const at = words.findIndex(
    (word, index) =>
      word === 'version:' && words[index - 1] === 'schema' && words[index - 2] === 'Default',
  )
  const version = at === -1 ? undefined : words[at + 1]

  return version?.endsWith('.') ? version.slice(0, -1) : version
}

/**
 * The schema version xct asks `xcresulttool get test-results` for, from the help of that command: 0.3.0, or the
 * tool's default when it is older (Xcode 26.6 refuses 0.3.0).
 */
const XcresultSchemaVersion = Schema.String.pipe(
  Schema.decodeTo(Schema.SemVerFromString, {
    decode: SchemaGetter.transformEffect(help => {
      const version = findDefaultVersion(help)
      return version === undefined
        ? Effect.fail(
            new SchemaIssue.InvalidValue({
              message: 'xcresulttool help names its default schema version',
            }),
          )
        : Effect.succeed(version)
    }),
    encode: SchemaGetter.forbidden(() => 'xct never writes the help of xcresulttool'),
  }),
  Schema.decodeTo(Schema.SemVer, {
    decode: SchemaGetter.transform(offered => SemVer.min(offered, SOURCE_LOCATIONS_SINCE)),
    encode: SchemaGetter.forbidden(() => 'xct never writes the help of xcresulttool'),
  }),
)

export default XcresultSchemaVersion
