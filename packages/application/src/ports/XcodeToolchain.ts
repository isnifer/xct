import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type XcodeUnavailable from '#application/errors/XcodeUnavailable'

/**
 * The Xcode this Mac uses: its version as `xcodebuild -version` names it, `Xcode 27.3`, its major version, and whether
 * its result bundles give the file and line of a failure.
 */
export default class XcodeToolchain extends Context.Service<
  XcodeToolchain,
  {
    readonly inspect: Effect.Effect<
      {
        readonly version: string
        readonly major: number
        readonly givesSourceLocations: boolean
      },
      XcodeUnavailable
    >
  }
>()('@xct/application/ports/XcodeToolchain') {}
