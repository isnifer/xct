import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import defineConfig from './defineConfig'
import type { KNOWN_MODELS, KNOWN_VERSIONS } from './knownSimulators.generated'

type WrittenConfig = Parameters<typeof defineConfig>[0]
type WrittenSimulator = NonNullable<WrittenConfig['simulators']>[string]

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

  it('suggests the simulator models and OS versions Xcode knows, and takes any other', () => {
    expectTypeOf<Extract<WrittenSimulator['model'], (typeof KNOWN_MODELS)[number]>>().toEqualTypeOf<
      (typeof KNOWN_MODELS)[number]
    >()
    expectTypeOf<
      Extract<Exclude<WrittenSimulator['os'], undefined>, (typeof KNOWN_VERSIONS)[number]>
    >().toEqualTypeOf<(typeof KNOWN_VERSIONS)[number]>()
    expectTypeOf<'iPhone 99'>().toExtend<WrittenSimulator['model']>()
  })
})
