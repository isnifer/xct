import { stripVTControlCharacters } from 'node:util'
import * as BunServices from '@effect/platform-bun/BunServices'
import { describe, expect, it } from '@effect/vitest'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as ChildProcess from 'effect/process/ChildProcess'
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner'
import * as Stream from 'effect/Stream'

const SAMPLE = `${import.meta.dirname}/../../../Fixtures/Sample`
const APP = `${import.meta.dirname}/../../../Fixtures/App`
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
const pressCtrlCAfterTheFirstTest = (times: number) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make(
        `${import.meta.dirname}/../dist/xct`,
        ['--run', 'slow', '--reporter', 'verbose'],
        { cwd: SAMPLE },
      ),
    )
    const firstTest = yield* Deferred.make<void>()
    const stdout = yield* handle.stdout.pipe(
      Stream.decodeText,
      Stream.tap(text =>
        text.includes(' ✓ ') ? Deferred.succeed(firstTest, undefined) : Effect.void,
      ),
      Stream.mkString,
      Effect.forkChild,
    )
    const stderr = yield* Effect.forkChild(Stream.mkString(Stream.decodeText(handle.stderr)))
    yield* Deferred.await(firstTest)
    for (let press = 0; press < times; press += 1) {
      process.kill(-Number(handle.pid), 'SIGINT')
    }
    const [took, exitCode] = yield* Effect.timed(handle.exitCode)
    return {
      stdout: stripVTControlCharacters(yield* Fiber.join(stdout)),
      stderr: stripVTControlCharacters(yield* Fiber.join(stderr)),
      exitCode,
      took,
    }
  }).pipe(Effect.provide(BunServices.layer))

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
    'tests only the tests a filter names, and gives xcodebuild the arguments after --',
    () =>
      Effect.gen(function* () {
        const filtered = yield* xct('--run', 'sample', 'ArithmeticTests/testAdds')
        const passedOn = yield* xct(
          '--run',
          'sample',
          '--',
          '-only-testing:SampleTests/Addition/addsZero()',
        )

        expect(
          [filtered, passedOn].map(({ stdout, exitCode }) => [
            exitCode,
            stdout.split('\n').filter(line => line.startsWith(' ✓') || line.startsWith(' Tests')),
          ]),
        ).toStrictEqual([
          [
            0,
            [
              expect.stringContaining('|sample · mac| SampleTests/ArithmeticTests (1 test)'),
              ' Tests     1 passed (1)',
            ],
          ],
          [
            0,
            [
              expect.stringContaining('|sample · mac| SampleTests/Addition (1 test)'),
              ' Tests     1 passed (1)',
            ],
          ],
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'tests on each simulator at once, sums up their runs, and shuts down the simulators it booted',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xctIn(APP, '--run', 'ui')
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const booted = yield* spawner
          .string(ChildProcess.make('xcrun', ['simctl', 'list', 'devices', 'booted']))
          .pipe(Effect.provide(BunServices.layer))

        expect([
          exitCode,
          stdout
            .split('\n')
            .filter(line => line.startsWith('✓ ui'))
            .toSorted(),
          stdout.split('\n').findLast(line => line.startsWith(' Tests')),
          ['iPhone 18 Pro (', 'Apple TV 4K (3rd generation) ('].filter(name =>
            booted.includes(name),
          ),
        ]).toStrictEqual([
          0,
          [
            expect.stringMatching(
              /^✓ ui · apple-tv · App · Apple TV 4K \(3rd generation\) · tvOS /,
            ),
            expect.stringMatching(/^✓ ui · iphone · App · iPhone 18 Pro · iOS /),
          ],
          ' Tests     25 passed | 3 skipped (28)',
          [],
        ])
      }).pipe(Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'stops the run on Ctrl-C, says so at once, and still reports the tests that ran as interrupted',
    () =>
      Effect.gen(function* () {
        const { stdout, stderr, exitCode } = yield* pressCtrlCAfterTheFirstTest(1)

        expect([
          exitCode,
          stderr.includes('xct: stopping the run'),
          stdout.includes(' Interrupted'),
          stdout.split('\n').find(line => line.startsWith(' Tests')),
        ]).toStrictEqual([130, true, true, expect.stringContaining(' passed')])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'quits at once on a second Ctrl-C, with no report',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode, took } = yield* pressCtrlCAfterTheFirstTest(2)

        expect([
          exitCode,
          stdout.includes(' Tests '),
          Duration.isLessThan(took, Duration.seconds(5)),
        ]).toStrictEqual([130, false, true])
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
