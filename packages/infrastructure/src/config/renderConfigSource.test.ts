import { describe, expect, it } from '@effect/vitest'
import renderConfigSource from './renderConfigSource'

describe(renderConfigSource, () => {
  it('writes the configuration through defineConfig, short values on one line and every run on its own', () => {
    expect(
      renderConfigSource({
        macs: { mac: {} },
        simulators: {
          'iphone-18-pro': { platform: 'iOS', model: 'iPhone 18 Pro', os: '27.3' },
          'apple-tv-4k-3rd-generation': {
            platform: 'tvOS',
            model: 'Apple TV 4K (3rd generation) (at 1080p)',
            os: '27.0',
          },
        },
        runs: [
          { name: 'app', project: "Team's App/App.xcodeproj", scheme: 'App', devices: ['mac'] },
          { name: 'tv', scheme: 'TV', devices: ['apple-tv-4k-3rd-generation'] },
        ],
      }),
    ).toBe(`import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  macs: { mac: {} },
  simulators: {
    'iphone-18-pro': { platform: 'iOS', model: 'iPhone 18 Pro', os: '27.3' },
    'apple-tv-4k-3rd-generation': {
      platform: 'tvOS',
      model: 'Apple TV 4K (3rd generation) (at 1080p)',
      os: '27.0',
    },
  },
  runs: [
    { name: 'app', project: 'Team\\'s App/App.xcodeproj', scheme: 'App', devices: ['mac'] },
    { name: 'tv', scheme: 'TV', devices: ['apple-tv-4k-3rd-generation'] },
  ],
})
`)
  })
})
