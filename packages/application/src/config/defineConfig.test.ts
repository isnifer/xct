import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import defineConfig from './defineConfig'

type WrittenConfig = Parameters<typeof defineConfig>[0]

describe(defineConfig, () => {
  it('takes the configuration as written, leaving out what has a default', () => {
    const config = { macs: { mac: {} }, runs: [{ name: 'unit', devices: ['mac'] }] }

    expect(defineConfig(config)).toBe(config)
  })

  it('refuses at compile time what xct would refuse', () => {
    expectTypeOf({
      macs: { mac: {} },
      runs: [{ name: 'unit', devices: ['mac'], retry: 'twice' }],
    }).not.toExtend<WrittenConfig>()
    expectTypeOf({
      simulators: { laptop: { platform: 'macOS' as const, model: 'MacBook' } },
      runs: [{ name: 'ui', devices: ['laptop'] }],
    }).not.toExtend<WrittenConfig>()
    expectTypeOf({ macs: { mac: {} } }).not.toExtend<WrittenConfig>()
  })
})
