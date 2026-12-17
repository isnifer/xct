import * as Schema from 'effect/Schema'

/** How a run stopped: its tests ran to the end, its build failed, or it was interrupted. */
const RunEnding = Schema.Literals(['tested', 'buildFailed', 'interrupted']).annotate({
  identifier: 'RunEnding',
})
type RunEnding = typeof RunEnding.Type

export default RunEnding
