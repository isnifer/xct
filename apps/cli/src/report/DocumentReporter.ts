import * as Schema from 'effect/Schema'

/** A report for machines, one document of every run once all are done: `json`, or `junit` XML. */
const DocumentReporter = Schema.Literals(['json', 'junit']).annotate({
  identifier: 'DocumentReporter',
})
type DocumentReporter = typeof DocumentReporter.Type

export default DocumentReporter
