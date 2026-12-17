import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { describe, expect, it } from '@effect/vitest'

const PLATFORM_PACKAGE = `xct-${process.platform}-${process.arch}`

const install = async (binary: string | null) => {
  const project = await mkdtemp(`${tmpdir()}/xct-launcher-`)
  const scope = `${project}/node_modules/@isnifer`
  await mkdir(`${scope}/xct`, { recursive: true })
  const [launcher] = (
    await Bun.build({ entrypoints: [`${import.meta.dirname}/launchXct.ts`], target: 'node' })
  ).outputs
  await Bun.write(
    `${scope}/xct/xct.js`,
    launcher ?? 'throw new Error("bun build gave no launcher")',
  )
  if (binary !== null) {
    await mkdir(`${scope}/${PLATFORM_PACKAGE}`, { recursive: true })
    await writeFile(`${scope}/${PLATFORM_PACKAGE}/xct`, `#!/bin/sh\n${binary}\n`)
    await chmod(`${scope}/${PLATFORM_PACKAGE}/xct`, 0o755)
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
}

describe('the xct launcher of the npm package', () => {
  it('runs the binary of this platform with the arguments, and exits with its code', async () => {
    const xct = await install('echo "$@"; exit 3')

    expect(xct('--run', 'sample', '--', 'Tests')).toStrictEqual({
      stdout: '--run sample -- Tests\n',
      stderr: '',
      exitCode: 3,
      signal: null,
    })
  })

  it('dies by the signal that ended the binary', async () => {
    const xct = await install('kill -TERM $$')

    expect(xct().signal).toBe('SIGTERM')
  })

  it('says which platforms xct runs on when no binary is installed for this one', async () => {
    const xct = await install(null)

    expect(xct('--version')).toStrictEqual({
      stdout: '',
      stderr: `xct: @isnifer/${PLATFORM_PACKAGE} is not installed; xct runs on macOS, on Apple silicon (darwin-arm64) or Intel (darwin-x64).\n`,
      exitCode: 1,
      signal: null,
    })
  })
})
