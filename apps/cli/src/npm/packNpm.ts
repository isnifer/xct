import { chmod, cp, mkdir, rm } from 'node:fs/promises'
import printDeclarations from '#cli/npm/printDeclarations'
import vitestXcode from '../../../vitest-xcode/package.json'
import cli from '../../package.json'

if (vitestXcode.version !== cli.version) {
  throw new Error(
    `Version mismatch: @isnifer/xct is ${cli.version}, @isnifer/vitest-xcode is ${vitestXcode.version}`,
  )
}

const NPM = `${import.meta.dirname}/../../dist/npm`
const RELEASE = `${import.meta.dirname}/../../dist/release`
const REPO_ROOT = `${import.meta.dirname}/../../../..`
const VITEST_XCODE_DIR = `${REPO_ROOT}/apps/vitest-xcode`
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

function buildVitestXcodeDeclarations(xctDeclarations: string): string {
  const xctConfigType = xctDeclarations.split('\n\n/** ')[0] ?? 'type XctConfig = unknown'
  return `import type { PoolRunnerInitializer } from 'vitest/node'

export ${xctConfigType}

export type XcodePluginOptions = {
  /** Inline xct configuration; when omitted, xct reads the nearest \`xct.config.ts\`. */
  readonly config?: XctConfig
  readonly runs?: ReadonlyArray<string>
  readonly devices?: ReadonlyArray<string>
  readonly physical?: boolean
  readonly include?: ReadonlyArray<string>
  readonly xcodebuildArgs?: ReadonlyArray<string>
}

export declare function xcode(options?: XcodePluginOptions): {
  readonly name: string
  config(): {
    readonly test: {
      readonly pool: PoolRunnerInitializer
      readonly include: Array<string>
      readonly isolate: boolean
      readonly forceRerunTriggers: Array<string>
      readonly watchTriggerPatterns: Array<{
        readonly pattern: RegExp
        readonly testsToRun: (file: string) => string
      }>
    }
  }
}

export declare function xcodePool(options?: XcodePluginOptions): PoolRunnerInitializer

export default xcode
`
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
const xctDeclarations = await printDeclarations()
await Bun.write(`${NPM}/xct/index.d.ts`, xctDeclarations)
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

const vitestXcodeBun = await Bun.build({
  entrypoints: [`${VITEST_XCODE_DIR}/src/bun.ts`],
  target: 'bun',
  format: 'esm',
  external: ['vitest', 'effect', '@effect/platform-bun'],
})
const [vitestXcodeBunScript] = vitestXcodeBun.outputs
if (vitestXcodeBunScript === undefined) {
  throw new Error('bun build gave no vitest-xcode bun bundle')
}

const vitestXcodeNode = await Bun.build({
  entrypoints: [`${VITEST_XCODE_DIR}/src/node.ts`],
  target: 'node',
  format: 'esm',
  external: ['vitest', 'effect', '@effect/platform-node'],
})
const [vitestXcodeNodeScript] = vitestXcodeNode.outputs
if (vitestXcodeNodeScript === undefined) {
  throw new Error('bun build gave no vitest-xcode node bundle')
}

await mkdir(`${NPM}/vitest-xcode/dist`, { recursive: true })
await Bun.write(`${NPM}/vitest-xcode/dist/bun.js`, vitestXcodeBunScript)
await Bun.write(`${NPM}/vitest-xcode/dist/node.js`, vitestXcodeNodeScript)
await Bun.write(
  `${NPM}/vitest-xcode/dist/index.d.ts`,
  buildVitestXcodeDeclarations(xctDeclarations),
)
await cp(`${VITEST_XCODE_DIR}/README.md`, `${NPM}/vitest-xcode/README.md`)
await cp(`${REPO_ROOT}/LICENSE`, `${NPM}/vitest-xcode/LICENSE`)
await Bun.write(
  `${NPM}/vitest-xcode/package.json`,
  JSON.stringify(
    {
      name: vitestXcode.name,
      version: cli.version,
      description: vitestXcode.description,
      license: 'MIT',
      repository: vitestXcode.repository,
      os: ['darwin'],
      type: 'module',
      exports: {
        '.': {
          types: './dist/index.d.ts',
          bun: './dist/bun.js',
          default: './dist/node.js',
        },
      },
      dependencies: {
        '@effect/platform-bun': vitestXcode.dependencies['@effect/platform-bun'],
        '@effect/platform-node': vitestXcode.dependencies['@effect/platform-node'],
        'effect': vitestXcode.dependencies.effect,
      },
      peerDependencies: vitestXcode.peerDependencies,
    },
    null,
    2,
  ),
)
