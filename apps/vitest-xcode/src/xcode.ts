import type { XcodeRuntime } from '#vitest-xcode/createXcodePoolWorker'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'
import xcodePool from '#vitest-xcode/xcodePool'

export default function xcode(runtime: XcodeRuntime, options: XcodePluginOptions = {}) {
  return {
    name: '@isnifer/vitest-xcode',
    config() {
      return {
        test: {
          pool: xcodePool(runtime, options),
          include: [...(options.include ?? ['**/*Tests.swift'])],
          fileParallelism: false,
          maxWorkers: 1,
          isolate: false,
        },
      }
    },
  }
}
