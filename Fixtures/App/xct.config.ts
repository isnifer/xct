import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  simulators: {
    iphone: {
      platform: 'iOS',
      model: 'iPhone 18 Pro',
      settings: {
        hardwareKeyboard: false,
        passwordAutoFill: false,
        statusBar: { time: '2026-12-14T05:41:00.000Z', batteryState: 'charged', batteryLevel: 100 },
        appearance: 'dark',
        reduceMotion: true,
      },
    },
    'apple-tv': {
      platform: 'tvOS',
      model: 'Apple TV 4K (3rd generation)',
      settings: { hardwareKeyboard: false, reduceMotion: true },
    },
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
