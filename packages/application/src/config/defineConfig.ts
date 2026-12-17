import type XctConfig from '#application/config/XctConfig'

/** The default export of `xct.config.ts`, typed as xct reads it: `export default defineConfig({ … })`. */
export default function defineConfig(config: typeof XctConfig.Encoded) {
  return config
}
