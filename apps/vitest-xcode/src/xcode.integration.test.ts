import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve as resolvePath } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = resolvePath(import.meta.dirname, '../../..')
const SAMPLE_DIR = resolvePath(REPO_ROOT, 'Fixtures/Sample')
const VITEST_BIN = resolvePath(REPO_ROOT, 'node_modules/.bin/vitest')
const BUILD_AND_TEST_TIMEOUT = 180_000
const isOff = process.env.XCT_INTEGRATION === undefined

function runVitest(
  runtime: 'node' | 'bun',
  args: ReadonlyArray<string>,
  options: { readonly cwd?: string; readonly env?: Record<string, string> } = {},
): Promise<{ readonly status: number; readonly output: string }> {
  const command = runtime === 'node' ? 'node' : 'bun'
  const commandArgs =
    runtime === 'node' ? [VITEST_BIN, 'run', ...args] : ['--bun', VITEST_BIN, 'run', ...args]
  return new Promise(resolve => {
    execFile(
      command,
      commandArgs,
      {
        cwd: options.cwd ?? SAMPLE_DIR,
        encoding: 'utf8',
        env: { ...process.env, NO_COLOR: '1', ...options.env },
      },
      (error, stdout, stderr) => {
        const status = error === null ? 0 : typeof error.code === 'number' ? error.code : 1
        resolve({
          status,
          output: `${stdout}${stderr}`,
        })
      },
    )
  })
}

describe.skipIf(isOff)('@isnifer/vitest-xcode on Fixtures/Sample', () => {
  it(
    'runs XCTest suites under Node.js',
    async () => {
      const { status, output } = await runVitest('node', ['ArithmeticTests.swift'])
      expect(status).toBe(0)
      expect(output).toContain('Tests/SampleTests/ArithmeticTests.swift')
      expect(output).toContain('3 passed | 1 skipped')
    },
    BUILD_AND_TEST_TIMEOUT,
  )

  it(
    'runs XCTest suites under Bun',
    async () => {
      const { status, output } = await runVitest('bun', ['ArithmeticTests.swift'])
      expect(status).toBe(0)
      expect(output).toContain('Tests/SampleTests/ArithmeticTests.swift')
      expect(output).toContain('3 passed | 1 skipped')
    },
    BUILD_AND_TEST_TIMEOUT,
  )

  it(
    'reports Swift Testing failures with source location under Node.js',
    async () => {
      const { status, output } = await runVitest('node', ['SwiftTestingTests.swift'], {
        env: { SAMPLE_RUN: 'failing' },
      })
      expect(status).toBe(1)
      expect(output).toContain('Addition > failsOnPurpose()')
      expect(output).toContain('Expectation failed: Sample.add(1, 1) == 3')
      expect(output).toContain('Tests/SampleTests/SwiftTestingTests.swift:8')
    },
    BUILD_AND_TEST_TIMEOUT,
  )

  it(
    'narrows execution with -t <pattern> under Node.js',
    async () => {
      const { status, output } = await runVitest('node', ['-t', 'testAdds'])
      expect(status).toBe(0)
      expect(output).toContain('Tests/SampleTests/ArithmeticTests.swift')
      expect(output).toContain('1 passed (1)')
    },
    BUILD_AND_TEST_TIMEOUT,
  )

  it(
    'runs with inline config and no xct.config.ts file',
    async () => {
      const dir = mkdtempSync(resolvePath(tmpdir(), 'vitest-xcode-inline-'))
      try {
        cpSync(resolvePath(SAMPLE_DIR, 'Package.swift'), resolvePath(dir, 'Package.swift'))
        cpSync(resolvePath(SAMPLE_DIR, 'Sources'), resolvePath(dir, 'Sources'), { recursive: true })
        cpSync(resolvePath(SAMPLE_DIR, 'Tests'), resolvePath(dir, 'Tests'), { recursive: true })
        symlinkSync(resolvePath(REPO_ROOT, 'node_modules'), resolvePath(dir, 'node_modules'))
        writeFileSync(
          resolvePath(dir, 'vitest.config.ts'),
          [
            "import { xcode } from '@isnifer/vitest-xcode'",
            "import { defineConfig } from 'vitest/config'",
            'export default defineConfig({',
            '  root: import.meta.dirname,',
            '  plugins: [xcode({ config: { macs: { mac: {} }, runs: [{ name: "inline", devices: ["mac"] }] } })],',
            '})',
            '',
          ].join('\n'),
        )

        const { status, output } = await runVitest('node', ['ArithmeticTests.swift'], { cwd: dir })
        expect(status).toBe(0)
        expect(output).toContain('Tests/SampleTests/ArithmeticTests.swift')
        expect(output).toContain('3 passed | 1 skipped')
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    BUILD_AND_TEST_TIMEOUT,
  )
})
