import { stripVTControlCharacters } from 'node:util'
import * as BunServices from '@effect/platform-bun/BunServices'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as ChildProcess from 'effect/process/ChildProcess'
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner'
import * as Stream from 'effect/Stream'

const SAMPLE = `${import.meta.dirname}/../../../Fixtures/Sample`
const BUILD_AND_TEST_TIMEOUT = 600_000
const isOff = Bun.env.XCT_INTEGRATION === undefined

const xctIn = (directory: string, ...args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make(`${import.meta.dirname}/../dist/xct`, args, { cwd: directory }),
    )
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        Stream.mkString(Stream.decodeText(handle.stdout)),
        Stream.mkString(Stream.decodeText(handle.stderr)),
        handle.exitCode,
      ],
      { concurrency: 'unbounded' },
    )
    return {
      stdout: stripVTControlCharacters(stdout),
      stderr: stripVTControlCharacters(stderr),
      exitCode,
    }
  }).pipe(Effect.provide(BunServices.layer))
const xct = (...args: ReadonlyArray<string>) => xctIn(SAMPLE, ...args)

describe('xct', () => {
  it.effect.skipIf(isOff)(
    'tests the chosen run, writes each failed test with where it failed, and exits with 1',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--run', 'failing')

        expect([
          exitCode,
          stdout.split('\n').filter(line => line.startsWith('FAIL') || line.includes('❯')),
        ]).toStrictEqual([
          1,
          [
            'FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()',
            '  ❯ Tests/SampleTests/ArithmeticTests.swift:7',
            'FAIL SampleTests/Addition/failsOnPurpose()',
            '  ❯ Tests/SampleTests/SwiftTestingTests.swift:8',
          ],
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'exits with 0 when every test of the run passed',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--run', 'sample')

        expect([
          exitCode,
          stdout.split('\n').find(line => line.startsWith(' Tests')),
        ]).toStrictEqual([0, ' Tests     8 passed | 2 skipped (10)'])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'refuses a run the configuration does not have, naming the runs it has, and exits with 78',
    () =>
      Effect.gen(function* () {
        const { stdout, stderr, exitCode } = yield* xct('--run', 'nope')

        expect([
          exitCode,
          `${stdout}${stderr}`.includes(
            'no run "nope"; runs: sample, failing, slow, flaky, covered, undercovered',
          ),
        ]).toStrictEqual([78, true])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'reads a configuration that imports defineConfig in a project with no node_modules',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const project = yield* fileSystem.makeTempDirectoryScoped()
        yield* fileSystem.writeFileString(
          `${project}/xct.config.ts`,
          "import { defineConfig } from '@isnifer/xct'\n\nexport default defineConfig({ macs: { mac: {} }, runs: [{ name: 'unit', devices: ['mac'] }] })\n",
        )

        const { stdout, stderr, exitCode } = yield* xctIn(project, '--run', 'nope')

        expect([
          exitCode,
          `${stdout}${stderr}`.includes('no run "nope"; runs: unit'),
        ]).toStrictEqual([78, true])
      }).pipe(Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )
})
