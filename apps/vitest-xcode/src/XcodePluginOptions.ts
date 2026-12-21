type XcodePluginOptions = {
  readonly runs?: ReadonlyArray<string>
  readonly devices?: ReadonlyArray<string>
  readonly physical?: boolean
  readonly include?: ReadonlyArray<string>
  readonly xcodebuildArgs?: ReadonlyArray<string>
}

export type { XcodePluginOptions as default }
