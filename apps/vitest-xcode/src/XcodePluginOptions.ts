import type XctConfig from '@xct/application/config/XctConfig'

type XcodePluginOptions = {
  /** Inline xct configuration; when omitted, xct reads the nearest `xct.config.ts`. */
  readonly config?: typeof XctConfig.Encoded
  readonly runs?: ReadonlyArray<string>
  readonly devices?: ReadonlyArray<string>
  readonly physical?: boolean
  readonly include?: ReadonlyArray<string>
  readonly xcodebuildArgs?: ReadonlyArray<string>
}

export type { XcodePluginOptions as default }
