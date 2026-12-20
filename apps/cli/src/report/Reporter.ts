import * as Schema from 'effect/Schema'
import DocumentReporter from './DocumentReporter'
import HumanReporter from './HumanReporter'

/** A reporter `--reporter` names: one for people, a document for machines, or `github-actions` annotations. */
const Reporter = Schema.Literals([
  ...HumanReporter.literals,
  ...DocumentReporter.literals,
  'github-actions',
]).annotate({ identifier: 'Reporter' })
type Reporter = typeof Reporter.Type

export default Reporter
