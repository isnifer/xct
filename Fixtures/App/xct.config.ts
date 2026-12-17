import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  simulators: {
    iphone: {
      platform: 'iOS',
      model: 'iPhone 18 Pro',
      settings: { hardwareKeyboard: false, statusBar: { time: '9:41' }, appearance: 'dark' },
    },
    'apple-tv': { platform: 'tvOS', model: 'Apple TV 4K (3rd generation)' },
  },
  runs: [
    {
      name: 'ui',
      project: 'App.xcodeproj',
      scheme: 'App',
      devices: ['iphone', 'apple-tv'],
      slowTestThreshold: 30_000,
    },
    {
      name: 'ui-failing',
      project: 'App.xcodeproj',
      scheme: 'App',
      devices: ['iphone', 'apple-tv'],
      slowTestThreshold: 30_000,
      testEnvironment: { APP_FAIL: '1' },
    },
  ],
})
