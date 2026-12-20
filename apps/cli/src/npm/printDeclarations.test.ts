import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { beforeAll, describe, expect, it } from '@effect/vitest'
import printDeclarations from '#cli/npm/printDeclarations'

const REPOSITORY = `${import.meta.dirname}/../../../..`
const FIXTURES = ['App', 'Sample', 'Snapshots'] as const
/** TypeScript starts a compiler for the declarations and one per check, slow while the other test files run. */
const TYPECHECK_TIMEOUT = 30_000

const project = await mkdtemp(`${tmpdir()}/xct-types-`)
const typecheck = async (...configs: ReadonlyArray<string>) => {
  const check = Bun.spawn(
    [
      `${REPOSITORY}/node_modules/.bin/tsc`,
      '--noEmit',
      '--strict',
      '--module',
      'esnext',
      '--moduleResolution',
      'bundler',
      '--target',
      'esnext',
      '--types',
      '',
      ...configs,
    ],
    { cwd: project, stdout: 'pipe' },
  )
  return { exitCode: await check.exited, output: await new Response(check.stdout).text() }
}

describe('the types of the npm package', () => {
  beforeAll(async () => {
    const xct = `${project}/node_modules/@isnifer/xct`
    await mkdir(xct, { recursive: true })
    await writeFile(
      `${xct}/package.json`,
      JSON.stringify({
        name: '@isnifer/xct',
        type: 'module',
        exports: { '.': { types: './index.d.ts', default: './index.js' } },
      }),
    )
    await writeFile(`${xct}/index.d.ts`, await printDeclarations())
  }, TYPECHECK_TIMEOUT)

  it(
    'take the xct.config.ts of every fixture',
    async () => {
      for (const fixture of FIXTURES) {
        await cp(
          `${REPOSITORY}/Fixtures/${fixture}/xct.config.ts`,
          `${project}/${fixture}.config.ts`,
        )
      }

      await expect(
        typecheck(...FIXTURES.map(fixture => `${project}/${fixture}.config.ts`)),
      ).resolves.toStrictEqual({ exitCode: 0, output: '' })
    },
    TYPECHECK_TIMEOUT,
  )

  it(
    'refuse at compile time what xct would refuse',
    async () => {
      await writeFile(
        `${project}/xct.config.ts`,
        `import { defineConfig } from '@isnifer/xct'\n\nexport default defineConfig({ macs: { mac: {} }, runs: [{ name: 'unit', devices: ['mac'], retry: 'twice' }] })\n`,
      )

      await expect(typecheck(`${project}/xct.config.ts`)).resolves.toStrictEqual({
        exitCode: 1,
        output: expect.stringContaining(
          "xct.config.ts(3,91): error TS2322: Type 'string' is not assignable to type 'number'.",
        ),
      })
    },
    TYPECHECK_TIMEOUT,
  )
})
