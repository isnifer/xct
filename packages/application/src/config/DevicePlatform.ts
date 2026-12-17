import * as Schema from 'effect/Schema'

/** The platforms of a simulator or a physical device; a Mac tests on itself. */
const DevicePlatform = Schema.Literals(['iOS', 'tvOS', 'watchOS', 'visionOS'])

export default DevicePlatform
