import * as Order from 'effect/Order'
import type RunOutcome from './RunOutcome'

const rank = {
  passed: 0,
  noTests: 1,
  failed: 1,
  buildFailed: 2,
  interrupted: 3,
} satisfies Record<RunOutcome, number>

/** Which outcome is worse: of several runs, the worst outcome stands for them all. */
const RunOutcomeSeverity: Order.Order<RunOutcome> = Order.mapInput(
  Order.Number,
  (outcome: RunOutcome) => rank[outcome],
)

export default RunOutcomeSeverity
