import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'

const PLATFORM_PACKAGE = `xct-${process.platform}-${process.arch}`

const install = (binary: string | null) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const project = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'xct-launcher-' })
    const scope = `${project}/node_modules/@isnifer`
    yield* fileSystem.makeDirectory(`${scope}/xct`, { recursive: true })
    const [launcher] = (yield* Effect.promise(() =>
      Bun.build({ entrypoints: [`${import.meta.dirname}/launchXct.ts`], target: 'node' }),
    )).outputs
    yield* Effect.promise(() =>
      Bun.write(`${scope}/xct/xct.js`, launcher ?? 'throw new Error("bun build gave no launcher")'),
    )
    if (binary !== null) {
      yield* fileSystem.makeDirectory(`${scope}/${PLATFORM_PACKAGE}`, { recursive: true })
      yield* fileSystem.writeFileString(
        `${scope}/${PLATFORM_PACKAGE}/xct`,
        `#!/bin/sh\n${binary}\n`,
      )
      yield* fileSystem.chmod(`${scope}/${PLATFORM_PACKAGE}/xct`, 0o755)
    }
    return (...args: ReadonlyArray<string>) => {
      const run = Bun.spawnSync([process.execPath, `${scope}/xct/xct.js`, ...args])
      return {
        stdout: run.stdout.toString(),
        stderr: run.stderr.toString(),
        exitCode: run.exitCode,
        signal: run.signalCode ?? null,
      }
    }
  })

layer(BunFileSystem.layer)('the xct launcher of the npm package', it => {
  it.effect('runs the binary of this platform with the arguments, and exits with its code', () =>
    Effect.gen(function* () {
      const xct = yield* install('echo "$@"; exit 3')

      expect(xct('--run', 'sample', '--', 'Tests')).toStrictEqual({
        stdout: '--run sample -- Tests\n',
        stderr: '',
        exitCode: 3,
        signal: null,
      })
    }),
  )

  it.effect('dies by the signal that ended the binary', () =>
    Effect.gen(function* () {
      const xct = yield* install('kill -TERM $$')

      expect(xct().signal).toBe('SIGTERM')
    }),
  )

  it.effect('says which platforms xct runs on when no binary is installed for this one', () =>
    Effect.gen(function* () {
      const xct = yield* install(null)

      expect(xct('--version')).toStrictEqual({
        stdout: '',
        stderr: `xct: @isnifer/${PLATFORM_PACKAGE} is not installed; xct runs on macOS, on Apple silicon (darwin-arm64) or Intel (darwin-x64).\n`,
        exitCode: 1,
        signal: null,
      })
    }),
  )
})
