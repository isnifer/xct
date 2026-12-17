import * as Schema from 'effect/Schema'

/**
 * What a simulator device shows now: no simulator of it is booted (or, for a later worker, tested on) yet; its simulator
 * gave no screen in time, as one still booting does; or its screen as a PNG.
 */
const SimulatorScreen = Schema.Union([
  Schema.TaggedStruct('NotBooted', {}),
  Schema.TaggedStruct('NoScreen', { simulator: Schema.NonEmptyString }),
  Schema.TaggedStruct('Screen', { simulator: Schema.NonEmptyString, png: Schema.Uint8Array }),
])
type SimulatorScreen = typeof SimulatorScreen.Type

export default SimulatorScreen
