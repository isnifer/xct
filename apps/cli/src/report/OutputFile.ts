import * as Schema from 'effect/Schema'
import DocumentReporter from './DocumentReporter'

/** `--output-file json=<path>`: the file a document reporter writes instead of standard output. */
const OutputFile = Schema.TemplateLiteralParser([DocumentReporter, '=', Schema.NonEmptyString])
type OutputFile = typeof OutputFile.Type

export default OutputFile
