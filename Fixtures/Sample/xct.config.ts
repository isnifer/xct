import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  macs: { mac: {} },
  runs: [
    { name: 'sample', devices: ['mac'] },
    { name: 'failing', devices: ['mac'], testEnvironment: { SAMPLE_FAIL: '1' } },
    {
      name: 'failing-then-slow',
      devices: ['mac'],
      testEnvironment: { SAMPLE_FAIL: '1', SAMPLE_SLOW: '60' },
    },
    { name: 'slow', devices: ['mac'], testEnvironment: { SAMPLE_SLOW: '8' } },
    {
      name: 'slow-to-stop',
      devices: ['mac'],
      testEnvironment: { SAMPLE_SLOW: '60', SAMPLE_IGNORES_CTRL_C: '1' },
    },
    { name: 'flaky', devices: ['mac'], retry: 1, testEnvironment: { SAMPLE_FLAKY: '1' } },
    { name: 'covered', devices: ['mac'], coverage: { enabled: true, lines: 100 } },
    {
      name: 'undercovered',
      devices: ['mac'],
      coverage: { enabled: true, lines: 90, targets: ['SampleTests'] },
    },
  ],
})
