import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import printDeclarations from '#cli/npm/printDeclarations'

const REPOSITORY = `${import.meta.dirname}/../../../..`
const FIXTURES = ['App', 'Sample', 'Snapshots'] as const
/** TypeScript starts a compiler for the declarations and one per check, slow while the other test files run. */
const TYPECHECK_TIMEOUT = 30_000

class TypesFixture extends Context.Service<TypesFixture, { readonly project: string }>()(
  '@isnifer/xct/test/TypesFixture',
) {
  static readonly layer = Layer.effect(
    TypesFixture,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const project = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'xct-types-' })
      const xct = `${project}/node_modules/@isnifer/xct`
      yield* fileSystem.makeDirectory(xct, { recursive: true })
      yield* fileSystem.writeFileString(
        `${xct}/package.json`,
        JSON.stringify({
          name: '@isnifer/xct',
          type: 'module',
          exports: { '.': { types: './index.d.ts', default: './index.js' } },
        }),
      )
      yield* fileSystem.writeFileString(
        `${xct}/index.d.ts`,
        yield* Effect.promise(() => printDeclarations()),
      )
      return TypesFixture.of({ project })
    }),
  ).pipe(Layer.provideMerge(BunFileSystem.layer))
}

const typecheck = (project: string, ...configs: ReadonlyArray<string>) =>
  Effect.promise(async () => {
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
  })

layer(TypesFixture.layer, { timeout: TYPECHECK_TIMEOUT })('the types of the npm package', it => {
  it.effect(
    'take the xct.config.ts of every fixture',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const { project } = yield* TypesFixture
        for (const fixture of FIXTURES) {
          yield* fileSystem.copyFile(
            `${REPOSITORY}/Fixtures/${fixture}/xct.config.ts`,
            `${project}/${fixture}.config.ts`,
          )
        }

        expect(
          yield* typecheck(project, ...FIXTURES.map(fixture => `${project}/${fixture}.config.ts`)),
        ).toStrictEqual({ exitCode: 0, output: '' })
      }),
    TYPECHECK_TIMEOUT,
  )

  it.effect(
    'refuse at compile time what xct would refuse',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const { project } = yield* TypesFixture
        yield* fileSystem.writeFileString(
          `${project}/xct.config.ts`,
          `import { defineConfig } from '@isnifer/xct'\n\nexport default defineConfig({ macs: { mac: {} }, runs: [{ name: 'unit', devices: ['mac'], retry: 'twice' }] })\n`,
        )

        expect(yield* typecheck(project, `${project}/xct.config.ts`)).toStrictEqual({
          exitCode: 1,
          output: expect.stringContaining(
            "xct.config.ts(3,91): error TS2322: Type 'string' is not assignable to type 'number'.",
          ),
        })
      }),
    TYPECHECK_TIMEOUT,
  )
})
