import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = resolve(import.meta.dirname, '../../..')
const SAMPLE_DIR = resolve(REPO_ROOT, 'Fixtures/Sample')
const VITEST_BIN = resolve(REPO_ROOT, 'node_modules/.bin/vitest')
const isOff = process.env.XCT_INTEGRATION === undefined

function runVitest(
  runtime: 'node' | 'bun',
  args: ReadonlyArray<string>,
  env: Record<string, string> = {},
) {
  const command = runtime === 'node' ? 'node' : 'bun'
  const commandArgs =
    runtime === 'node' ? [VITEST_BIN, 'run', ...args] : ['--bun', VITEST_BIN, 'run', ...args]
  const result = spawnSync(command, commandArgs, {
    cwd: SAMPLE_DIR,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', ...env },
  })
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
  }
}

describe.skipIf(isOff)('@isnifer/vitest-xcode on Fixtures/Sample', () => {
  it('runs XCTest suites under Node.js', () => {
    const { status, output } = runVitest('node', ['ArithmeticTests.swift'])
    expect(status).toBe(0)
    expect(output).toContain('Tests/SampleTests/ArithmeticTests.swift')
    expect(output).toContain('3 passed | 1 skipped')
  }, 60_000)

  it('runs XCTest suites under Bun', () => {
    const { status, output } = runVitest('bun', ['ArithmeticTests.swift'])
    expect(status).toBe(0)
    expect(output).toContain('Tests/SampleTests/ArithmeticTests.swift')
    expect(output).toContain('3 passed | 1 skipped')
  }, 60_000)

  it('reports Swift Testing failures with source location under Node.js', () => {
    const { status, output } = runVitest('node', ['SwiftTestingTests.swift'], {
      SAMPLE_RUN: 'failing',
    })
    expect(status).toBe(1)
    expect(output).toContain('Addition > failsOnPurpose()')
    expect(output).toContain('Expectation failed: Sample.add(1, 1) == 3')
    expect(output).toContain('Tests/SampleTests/SwiftTestingTests.swift:8')
  }, 60_000)
})
