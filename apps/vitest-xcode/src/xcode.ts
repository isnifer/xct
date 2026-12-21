import type { XcodeRuntime } from '#vitest-xcode/createXcodeRunCoordinator'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'
import xcodePool from '#vitest-xcode/xcodePool'

const DEFAULT_FORCE_RERUN_TRIGGERS = [
  '**/Sources/**/*.swift',
  '**/Package.swift',
  '**/xct.config.ts',
  '**/*.xcodeproj/project.pbxproj',
]

export default function xcode(runtime: XcodeRuntime, options: XcodePluginOptions = {}) {
  return {
    name: '@isnifer/vitest-xcode',
    config() {
      return {
        test: {
          pool: xcodePool(runtime, options),
          include: [...(options.include ?? ['**/*Tests.swift'])],
          isolate: false,
          forceRerunTriggers: [...DEFAULT_FORCE_RERUN_TRIGGERS],
          watchTriggerPatterns: [
            {
              pattern: /Tests\.swift$/,
              testsToRun: (file: string) => file,
            },
          ],
        },
      }
    },
  }
}
