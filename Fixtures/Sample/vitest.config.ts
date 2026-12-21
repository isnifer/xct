import { xcode } from '@isnifer/vitest-xcode'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [xcode({ runs: [process.env.SAMPLE_RUN ?? 'sample'] })],
})
