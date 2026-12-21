import type { PoolRunnerInitializer } from 'vitest/node'
import createXcodePoolWorker from '#vitest-xcode/createXcodePoolWorker'
import createXcodeRunCoordinator from '#vitest-xcode/createXcodeRunCoordinator'
import type { XcodeRuntime } from '#vitest-xcode/createXcodeRunCoordinator'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'

export default function xcodePool(
  runtime: XcodeRuntime,
  options: XcodePluginOptions = {},
): PoolRunnerInitializer {
  const coordinator = createXcodeRunCoordinator(options, runtime)
  return {
    name: 'xcode',
    createPoolWorker(poolOptions) {
      return createXcodePoolWorker(poolOptions, coordinator, runtime)
    },
  }
}
