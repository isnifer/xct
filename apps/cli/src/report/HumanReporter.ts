import * as Schema from 'effect/Schema'

/** A report for whoever reads the terminal: `default` a line per suite, `verbose` a line per test, `minimal` only what failed and the counts. */
const HumanReporter = Schema.Literals(['default', 'verbose', 'minimal']).annotate({
  identifier: 'HumanReporter',
})
type HumanReporter = typeof HumanReporter.Type

export default HumanReporter
