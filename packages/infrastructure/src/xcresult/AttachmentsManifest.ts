import * as Schema from 'effect/Schema'

/**
 * The `manifest.json` of `xcresulttool export attachments`: the files it exported for each test, the test named as
 * `Suite/test()` with its target in a URL, `test://com.apple.xcode/<project>/<Target>/…`. A test runner that crashed is
 * named without a URL, with its crash log.
 */
const AttachmentsManifest = Schema.Array(
  Schema.Struct({
    testIdentifier: Schema.optionalKey(Schema.String),
    testIdentifierURL: Schema.optionalKey(Schema.String),
    attachments: Schema.Array(Schema.Struct({ exportedFileName: Schema.NonEmptyString })),
  }),
)

export default AttachmentsManifest
