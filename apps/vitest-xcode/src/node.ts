import * as NodeServices from '@effect/platform-node/NodeServices'
import nodeProcessLocks from '@xct/infrastructure/locks/nodeProcessLocks'
import * as Layer from 'effect/Layer'
import type { PoolRunnerInitializer } from 'vitest/node'
import { XCT_CACHES } from '#vitest-xcode/createXcodeRunCoordinator'
import type { XcodeRuntime } from '#vitest-xcode/createXcodeRunCoordinator'
import createXcode from '#vitest-xcode/xcode'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'
import createXcodePool from '#vitest-xcode/xcodePool'

const nodeRuntime: XcodeRuntime = {
  layer: nodeProcessLocks(XCT_CACHES).pipe(Layer.provideMerge(NodeServices.layer)),
}

export function xcode(options: XcodePluginOptions = {}) {
  return createXcode(nodeRuntime, options)
}

export function xcodePool(options: XcodePluginOptions = {}): PoolRunnerInitializer {
  return createXcodePool(nodeRuntime, options)
}

export type { default as XcodePluginOptions } from '#vitest-xcode/XcodePluginOptions'
export default xcode
