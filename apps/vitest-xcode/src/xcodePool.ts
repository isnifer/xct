import type { PoolRunnerInitializer } from 'vitest/node'
import createXcodePoolWorker from '#vitest-xcode/createXcodePoolWorker'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'

export default function xcodePool(options: XcodePluginOptions = {}): PoolRunnerInitializer {
  return {
    name: 'xcode',
    createPoolWorker(poolOptions) {
      return createXcodePoolWorker(poolOptions, options)
    },
  }
}
