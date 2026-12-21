import * as BunServices from '@effect/platform-bun/BunServices'
import defineConfig from '@xct/application/config/defineConfig'
import bunProcessLocks from '@xct/infrastructure/locks/bunProcessLocks'
import * as Layer from 'effect/Layer'
import type { PoolRunnerInitializer } from 'vitest/node'
import { XCT_CACHES } from '#vitest-xcode/createXcodeRunCoordinator'
import type { XcodeRuntime } from '#vitest-xcode/createXcodeRunCoordinator'
import createXcode from '#vitest-xcode/xcode'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'
import createXcodePool from '#vitest-xcode/xcodePool'

let configPluginRegistered = false

function ensureXctConfigPlugin(): void {
  if (configPluginRegistered) {
    return
  }
  configPluginRegistered = true
  Bun.plugin({
    name: '@isnifer/xct',
    setup(build) {
      build.module('@isnifer/xct', () => ({ exports: { defineConfig }, loader: 'object' }))
    },
  })
}

const bunRuntime: XcodeRuntime = {
  layer: bunProcessLocks(XCT_CACHES).pipe(Layer.provideMerge(BunServices.layer)),
  onStart: ensureXctConfigPlugin,
}

export function xcode(options: XcodePluginOptions = {}) {
  return createXcode(bunRuntime, options)
}

export function xcodePool(options: XcodePluginOptions = {}): PoolRunnerInitializer {
  return createXcodePool(bunRuntime, options)
}

export type { default as XcodePluginOptions } from '#vitest-xcode/XcodePluginOptions'
export default xcode
