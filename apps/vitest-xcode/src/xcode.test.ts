import * as NodeServices from '@effect/platform-node/NodeServices'
import nodeProcessLocks from '@xct/infrastructure/locks/nodeProcessLocks'
import * as Layer from 'effect/Layer'
import { describe, expect, it } from 'vitest'
import xcode from '#vitest-xcode/xcode'

const runtime = {
  layer: nodeProcessLocks('/tmp').pipe(Layer.provideMerge(NodeServices.layer)),
}

describe(xcode, () => {
  it('configures Swift watch triggers and default include glob', () => {
    const plugin = xcode(runtime)
    const { test } = plugin.config()

    expect(test.include).toStrictEqual(['**/*Tests.swift'])
    expect(test.forceRerunTriggers).toContain('**/Sources/**/*.swift')
    expect(test.forceRerunTriggers).toContain('**/Package.swift')
    expect(test.watchTriggerPatterns[0]?.testsToRun('/repo/Tests/ArithmeticTests.swift')).toBe(
      '/repo/Tests/ArithmeticTests.swift',
    )
  })
})
