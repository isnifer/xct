import { xcode } from '@isnifer/vitest-xcode'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: import.meta.dirname,
  plugins: [xcode({ runs: [process.env.SAMPLE_RUN ?? 'sample'] })],
})
