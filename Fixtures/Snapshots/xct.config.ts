import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  macs: { mac: {} },
  runs: [{ name: 'snapshots', devices: ['mac'] }],
})
