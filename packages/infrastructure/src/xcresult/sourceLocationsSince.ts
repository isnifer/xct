import * as SemVer from 'effect/SemVer'

/** The first schema version of `xcresulttool get test-results` that gives the source location of a failure. */
const sourceLocationsSince = SemVer.parseUnsafe('0.3.0')

export default sourceLocationsSince
