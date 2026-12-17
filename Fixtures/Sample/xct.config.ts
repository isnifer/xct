import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  macs: { mac: {} },
  runs: [
    { name: 'sample', scheme: 'Sample', devices: ['mac'] },
    { name: 'failing', scheme: 'Sample', devices: ['mac'], testEnvironment: { SAMPLE_FAIL: '1' } },
    { name: 'slow', scheme: 'Sample', devices: ['mac'], testEnvironment: { SAMPLE_SLOW: '8' } },
    { name: 'flaky', scheme: 'Sample', devices: ['mac'], testEnvironment: { SAMPLE_FLAKY: '1' } },
    { name: 'covered', scheme: 'Sample', devices: ['mac'], coverage: { enabled: true, lines: 100 } },
    {
      name: 'undercovered',
      scheme: 'Sample',
      devices: ['mac'],
      coverage: { enabled: true, lines: 90, targets: ['SampleTests'] },
    },
  ],
})
