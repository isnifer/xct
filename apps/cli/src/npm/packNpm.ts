import { chmod, cp, mkdir, rm } from 'node:fs/promises'
import printDeclarations from '#cli/npm/printDeclarations'
import cli from '../../package.json'

const NPM = `${import.meta.dirname}/../../dist/npm`
const RELEASE = `${import.meta.dirname}/../../dist/release`
const PLATFORMS = [
  { cpu: 'arm64', release: 'arm64' },
  { cpu: 'x64', release: 'x86_64' },
] as const
const shared = {
  version: cli.version,
  description: cli.description,
  license: 'MIT',
  repository: { type: 'git', url: 'git+https://github.com/isnifer/xct.git' },
}

await rm(NPM, { recursive: true, force: true })
for (const { cpu, release } of PLATFORMS) {
  const name = `xct-darwin-${cpu}`
  await mkdir(`${NPM}/${name}`, { recursive: true })
  await cp(`${RELEASE}/${release}/xct`, `${NPM}/${name}/xct`)
  await chmod(`${NPM}/${name}/xct`, 0o755)
  await Bun.write(
    `${NPM}/${name}/package.json`,
    JSON.stringify({ name: `@isnifer/${name}`, ...shared, os: ['darwin'], cpu: [cpu] }, null, 2),
  )
}
const launcher = await Bun.build({
  entrypoints: [`${import.meta.dirname}/launchXct.ts`],
  target: 'node',
  format: 'esm',
})
const [launcherScript] = launcher.outputs
if (launcherScript === undefined) {
  throw new Error('bun build gave no launcher script')
}
await Bun.write(`${NPM}/xct/xct.js`, launcherScript)
await chmod(`${NPM}/xct/xct.js`, 0o755)
const index = await Bun.build({
  entrypoints: [`${import.meta.dirname}/../index.ts`],
  target: 'node',
  format: 'esm',
})
const [indexScript] = index.outputs
if (indexScript === undefined) {
  throw new Error('bun build gave no index script')
}
await Bun.write(`${NPM}/xct/index.js`, indexScript)
await Bun.write(`${NPM}/xct/index.d.ts`, await printDeclarations())
await Bun.write(
  `${NPM}/xct/package.json`,
  JSON.stringify(
    {
      name: cli.name,
      ...shared,
      type: 'module',
      bin: { xct: 'xct.js' },
      exports: { '.': { types: './index.d.ts', default: './index.js' } },
      optionalDependencies: Object.fromEntries(
        PLATFORMS.map(({ cpu }) => [`@isnifer/xct-darwin-${cpu}`, cli.version]),
      ),
    },
    null,
    2,
  ),
)
