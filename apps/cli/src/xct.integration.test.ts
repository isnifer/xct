import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import * as BunServices from '@effect/platform-bun/BunServices'
import { describe, expect, it } from '@effect/vitest'
import projectArtifactsFolder from '@xct/infrastructure/xcodebuild/projectArtifactsFolder'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as ChildProcess from 'effect/process/ChildProcess'
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner'
import * as Schedule from 'effect/Schedule'
import * as Stream from 'effect/Stream'
import * as TestClock from 'effect/testing/TestClock'
import { onTestFailed } from 'vitest'

const SAMPLE = `${import.meta.dirname}/../../../Fixtures/Sample`
const APP = `${import.meta.dirname}/../../../Fixtures/App`
const SNAPSHOTS = `${import.meta.dirname}/../../../Fixtures/Snapshots`
const BUILD_AND_TEST_TIMEOUT = 600_000
const coverageRowsOf = (stdout: string) =>
  stdout
    .split('\n')
    .slice(stdout.split('\n').indexOf(' % Coverage report from xccov'))
    .filter(line => line.includes(' | '))
const isOff = Bun.env.XCT_INTEGRATION === undefined

const xctWith = (
  { directory, env }: { readonly directory: string; readonly env: Record<string, string> },
  args: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make(`${import.meta.dirname}/../dist/xct`, args, {
        cwd: directory,
        env,
        extendEnv: true,
      }),
    )
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        Stream.mkString(Stream.decodeText(handle.stdout)),
        Stream.mkString(Stream.decodeText(handle.stderr)),
        handle.exitCode,
      ],
      { concurrency: 'unbounded' },
    )
    onTestFailed(() => {
      console.error(
        `xct ${args.join(' ')} in ${directory} exited with ${exitCode}\n--- stdout\n${stdout}\n--- stderr\n${stderr}`,
      )
    })
    return {
      stdout: stripVTControlCharacters(stdout),
      stderr: stripVTControlCharacters(stderr),
      exitCode,
    }
  }).pipe(Effect.provide(BunServices.layer))
/** A home with no coding agent in it, whatever the agents' variables of this shell say. */
const agentsHome = (home: string) => ({
  HOME: home,
  PATH: `${home}/bin:/usr/bin:/bin`,
  CLAUDE_CONFIG_DIR: `${home}/.claude`,
  CODEX_HOME: `${home}/.codex`,
  XDG_CONFIG_HOME: `${home}/.config`,
  PI_CODING_AGENT_DIR: `${home}/.pi/agent`,
})
const xctIn = (directory: string, ...args: ReadonlyArray<string>) =>
  xctWith({ directory, env: {} }, args)
const xct = (...args: ReadonlyArray<string>) => xctIn(SAMPLE, ...args)
const REPOSITORY = resolve(`${import.meta.dirname}/../../..`)
/** The tests have run a while: xcodebuild writes its log as they go. */
const FILL_AFTER_TESTS_START = Duration.seconds(2)
/** A person presses Ctrl-C again a moment after xct says it is stopping, not at once. */
const SECOND_PRESS_DELAY = Duration.seconds(1)

const pressCtrlCAfterTheFirstTest = (run: string, times: number) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make(
        `${import.meta.dirname}/../dist/xct`,
        ['--run', run, '--reporter', 'verbose'],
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
    const stopping = yield* Deferred.make<void>()
    const stderr = yield* handle.stderr.pipe(
      Stream.decodeText,
      Stream.tap(text =>
        text.includes('xct: stopping the run')
          ? Deferred.succeed(stopping, undefined)
          : Effect.void,
      ),
      Stream.mkString,
      Effect.forkChild,
    )
    yield* Deferred.await(firstTest)
    process.kill(-Number(handle.pid), 'SIGINT')
    if (times === 2) {
      yield* Deferred.await(stopping)
      yield* TestClock.withLive(Effect.sleep(SECOND_PRESS_DELAY))
      process.kill(-Number(handle.pid), 'SIGINT')
    }
    const [took, exitCode] = yield* TestClock.withLive(Effect.timed(handle.exitCode))
    return {
      stdout: stripVTControlCharacters(yield* Fiber.join(stdout)),
      stderr: stripVTControlCharacters(yield* Fiber.join(stderr)),
      exitCode,
      took,
    }
  }).pipe(Effect.provide(BunServices.layer))

const WAITING = 'waiting for file changes'
const SHOW_CURSOR = '\u001B[?25h'
const startWatch = (...args: ReadonlyArray<string>) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const watching = Bun.spawn([`${import.meta.dirname}/../dist/xct`, 'watch', ...args], {
        cwd: SAMPLE,
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const output = { stdout: '', stderr: '' }
      const collect = async (stream: ReadableStream<Uint8Array>, into: 'stdout' | 'stderr') => {
        const decoder = new TextDecoder()
        for await (const chunk of stream) {
          output[into] += decoder.decode(chunk, { stream: true })
        }
      }
      void collect(watching.stdout, 'stdout')
      void collect(watching.stderr, 'stderr')
      return { watching, output }
    }),
    ({ watching }) => Effect.sync(() => watching.kill('SIGKILL')),
  ).pipe(
    Effect.map(({ watching, output }) => ({
      waitedFor: (times: number) =>
        Effect.promise(async () => {
          while (output.stderr.split(WAITING).length - 1 < times) {
            await Bun.sleep(100)
          }
        }),
      press: (key: string) =>
        Effect.promise(async () => {
          await watching.stdin.write(key)
          await watching.stdin.flush()
        }),
      exited: Effect.promise(() => watching.exited),
      output,
    })),
  )
const SAMPLE_REPORTS = `${resolve(SAMPLE)}/.xct`
/** The folder of xct's caches, where each project's logs and artifacts are. */
const XCT_CACHES = `${homedir()}/Library/Caches/xct`
/** A copy of the Sample fixture in a folder of its own, so its caches are its own too: the folder. */
const copySample = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem
  const project = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
  yield* Effect.forEach(
    ['Package.swift', 'Sources', 'Tests', 'xct.config.ts'],
    entry => fileSystem.copy(`${SAMPLE}/${entry}`, `${project}/${entry}`),
    { concurrency: 1 },
  )
  return project
})
const blankVarying = (xml: string) =>
  xml.replaceAll(/ (time|timestamp|hostname)="[^"]*"/g, ' $1=""')
const testsLines = (stdout: string) =>
  stripVTControlCharacters(stdout)
    .split('\n')
    .filter(line => line.startsWith(' Tests'))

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
    'lists the failed tests of an xct that tests a run while another xct starts the same run of the project, and both exit with 1',
    () =>
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const project = yield* copySample
        const testing = `test-without-building.*${XCT_CACHES}/${projectArtifactsFolder(project)}/DerivedData `

        const first = yield* Effect.forkScoped(xctIn(project, '--run', 'failing'))
        yield* spawner.exitCode(ChildProcess.make('pgrep', ['-f', testing])).pipe(
          Effect.repeat({
            until: code => code === 0,
            schedule: Schedule.spaced('200 millis'),
            times: 600,
          }),
          TestClock.withLive,
        )
        const second = yield* xctIn(project, '--run', 'failing')

        expect(
          [yield* Fiber.join(first), second].map(({ stdout, exitCode }) => [
            exitCode,
            stdout.split('\n').filter(line => line.startsWith('FAIL')),
          ]),
        ).toStrictEqual(
          Array.from({ length: 2 }, () => [
            1,
            [
              'FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()',
              'FAIL SampleTests/Addition/failsOnPurpose()',
            ],
          ]),
        )
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'stops at the first failed test with --bail 1, skips the test it stops, reports the later run it kept from starting as cancelled, and exits with 1',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct(
          '--bail',
          '1',
          '--run',
          'failing-then-slow',
          '--run',
          'slow',
          '--reporter',
          'verbose',
        )
        const lines = stdout.split('\n')

        expect([
          exitCode,
          lines.includes('FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()'),
          lines
            .filter(line => line.includes('testTakesTime()'))
            .map(line => line.slice(0, line.indexOf('testTakesTime()'))),
          stdout.includes('|slow · mac|'),
          lines.slice(lines.indexOf('↓ slow · mac · Sample · macOS')).slice(0, 3),
          stdout.includes('Interrupted'),
        ]).toStrictEqual([
          1,
          true,
          [' ↓ |failing-then-slow · mac| SampleTests/ArithmeticTests/'],
          false,
          ['↓ slow · mac · Sample · macOS', '', ' Cancelled by --bail'],
          false,
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'goes on with --bail past a failed test that passes on its retry',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--bail', '1', '--run', 'flaky')

        expect([
          exitCode,
          stdout.split('\n').find(line => line.startsWith(' Tests')),
        ]).toStrictEqual([0, expect.stringContaining('1 flaky')])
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
    'tells swift-snapshot-testing to rewrite the snapshots that do not match with -u and --update',
    () =>
      Effect.gen(function* () {
        const runs = yield* Effect.forEach(
          ['-u', '--update'],
          flag => xct('--run', 'sample', flag, 'ArithmeticTests/testFailsOnPurpose'),
          { concurrency: 1 },
        )

        expect(
          runs.map(({ stdout, exitCode }) => [
            exitCode,
            stdout.split('\n').filter(line => line.includes('snapshots record')),
          ]),
        ).toStrictEqual([
          [1, [expect.stringContaining('snapshots record')]],
          [1, [expect.stringContaining('snapshots record')]],
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'counts the snapshots swift-snapshot-testing wrote, found wrong and rewrote, and lists those it wrote and rewrote',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const references = `${SNAPSHOTS}/Tests/SnapshotsTests/__Snapshots__`
        yield* fileSystem.remove(references, { recursive: true, force: true })
        const written = yield* xctIn(SNAPSHOTS)
        yield* fileSystem.writeFileString(
          `${references}/GreetingTests/testGreets.1.txt`,
          'Hello, someone else',
        )
        const wrong = yield* xctIn(SNAPSHOTS)
        const rewritten = yield* xctIn(SNAPSHOTS, '-u')

        expect(
          [written, wrong, rewritten].map(({ stdout, exitCode }) => [
            exitCode,
            stdout
              .split('\n')
              .filter(
                line =>
                  line.startsWith(' Snapshots') || line.startsWith(' +') || line.startsWith(' ~'),
              ),
          ]),
        ).toStrictEqual([
          [
            0,
            [
              ' + SnapshotsTests/GreetingTests/testGreets() ❯ Tests/SnapshotsTests/__Snapshots__/GreetingTests/testGreets.1.txt',
              ' Snapshots 1 written',
            ],
          ],
          [1, [' Snapshots 1 failed']],
          [0, [' ~ SnapshotsTests/GreetingTests/testGreets()', ' Snapshots 1 updated']],
        ])
      }).pipe(Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes a hint under a snapshot that does not match its reference',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const references = `${SNAPSHOTS}/Tests/SnapshotsTests/__Snapshots__`
        yield* fileSystem.remove(references, { recursive: true, force: true })
        yield* xctIn(SNAPSHOTS)
        yield* fileSystem.writeFileString(
          `${references}/GreetingTests/testGreets.1.txt`,
          'Hello, someone else',
        )
        const { stdout } = yield* xctIn(SNAPSHOTS)

        expect(stdout.split('\n').filter(line => line.startsWith('  hint: '))).toStrictEqual([
          '  hint: If the change is intended, run xct -u to rewrite the reference; otherwise fix the code the snapshot shows.',
        ])
      }).pipe(Effect.provide(BunServices.layer)),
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
    'builds in the -derivedDataPath given after -- instead of its own build folder',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const derivedData = `${yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())}/DerivedData`

        const { exitCode } = yield* xct('--run', 'sample', '--', '-derivedDataPath', derivedData)

        expect([exitCode, yield* fileSystem.exists(`${derivedData}/Build/Products`)]).toStrictEqual(
          [0, true],
        )
      }).pipe(Effect.provide(BunServices.layer)),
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
        const { stdout, stderr, exitCode } = yield* pressCtrlCAfterTheFirstTest('slow', 1)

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
        const { stdout, exitCode, took } = yield* pressCtrlCAfterTheFirstTest('slow-to-stop', 2)

        expect([
          exitCode,
          stdout.includes(' Tests '),
          Duration.isLessThan(took, Duration.seconds(5)),
        ]).toStrictEqual([130, false, true])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'watch runs the tests, again on a, only the failed ones on f, and quits with 0 on q',
    () =>
      Effect.gen(function* () {
        const watch = yield* startWatch('--run', 'failing')
        yield* watch.waitedFor(1)
        yield* watch.press('a')
        yield* watch.waitedFor(2)
        yield* watch.press('f')
        yield* watch.waitedFor(3)
        yield* watch.press('q')

        expect([yield* watch.exited, testsLines(watch.output.stdout)]).toStrictEqual([
          0,
          [
            ' Tests     2 failed | 6 passed | 2 skipped (10)',
            ' Tests     2 failed | 6 passed | 2 skipped (10)',
            ' Tests     2 failed (2)',
          ],
        ])
      }).pipe(Effect.scoped),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'watch runs the tests again when a file of the project changes, and not for its build output',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const watch = yield* startWatch('--run', 'sample', 'ArithmeticTests/testAdds')
        yield* watch.waitedFor(1)
        yield* fileSystem.makeDirectory(`${SAMPLE}/.build`, { recursive: true })
        yield* fileSystem.writeFileString(`${SAMPLE}/.build/xct-watch-ignored.txt`, '')
        yield* fileSystem.writeFileString(`${SAMPLE}/xct-watch-changed.txt`, '')
        yield* watch.waitedFor(2)
        yield* watch.press('q')

        expect([yield* watch.exited, testsLines(watch.output.stdout)]).toStrictEqual([
          0,
          [' Tests     1 passed (1)', ' Tests     1 passed (1)'],
        ])
      }).pipe(
        Effect.ensuring(
          Effect.promise(() =>
            Promise.all([
              Bun.file(`${SAMPLE}/xct-watch-changed.txt`).delete(),
              Bun.file(`${SAMPLE}/.build/xct-watch-ignored.txt`).delete(),
            ]),
          ),
        ),
        Effect.scoped,
        Effect.provide(BunServices.layer),
      ),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    "fails a test that passes only on a retry with --retry 0, as --retry overrides the run's retry",
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--retry', '0', '--run', 'flaky')

        expect([
          exitCode,
          stdout.split('\n').includes('FAIL SampleTests/FlakyTests/testPassesOnRetry()'),
        ]).toStrictEqual([1, true])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    "stops a test at its first failure with --repeat, as --repeat overrides the run's retry",
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--repeat', '3', '--run', 'flaky')

        expect([
          exitCode,
          stdout.split('\n').includes('FAIL SampleTests/FlakyTests/testPassesOnRetry()'),
        ]).toStrictEqual([1, true])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'counts each test once with --repeat, however many times it ran',
    () =>
      Effect.gen(function* () {
        const countsOf = (stdout: string) =>
          stdout.split('\n').find(line => line.startsWith(' Tests'))
        const once = yield* xct('--run', 'sample')
        const repeated = yield* xct('--repeat', '3', '--run', 'sample')

        expect([repeated.exitCode, countsOf(repeated.stdout)]).toStrictEqual([
          0,
          countsOf(once.stdout),
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'refuses --repeat under 2, and --repeat with --retry, and exits with 1',
    () =>
      Effect.gen(function* () {
        const once = yield* xct('--repeat', '1', '--run', 'sample')
        const both = yield* xct('--repeat', '2', '--retry', '1', '--run', 'sample')

        expect([
          once.exitCode,
          `${once.stdout}${once.stderr}`.includes('Invalid value for flag --repeat: "1"'),
          both.exitCode,
          `${both.stdout}${both.stderr}`.includes('--retry and --repeat cannot go together'),
        ]).toStrictEqual([1, true, 1, true])
      }),
  )

  it.effect.skipIf(isOff)(
    'runs the chosen run as many times over as --iterations says, each pass with its own log, and exits with the worst',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--iterations', '2', '--run', 'failing')
        const lines = stdout.split('\n')

        expect([
          exitCode,
          lines.filter(line => line.startsWith('× failing · mac')),
          lines
            .filter(line => line.startsWith(' log: '))
            .map(line => line.split('/').slice(-2).join('/')),
        ]).toStrictEqual([
          1,
          [
            '× failing · mac · iteration 1 · Sample · macOS',
            '× failing · mac · iteration 2 · Sample · macOS',
          ],
          ['failing-mac-iteration-1/test.log', 'failing-mac-iteration-2/test.log'],
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'starts no next iteration once --bail stopped a pass',
    () =>
      Effect.gen(function* () {
        const { stdout } = yield* xct('--iterations', '2', '--bail', '1', '--run', 'failing')

        expect([
          stdout.includes('× failing · mac · iteration 1'),
          stdout.includes('iteration 2'),
        ]).toStrictEqual([true, false])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'runs with --last-failed only the tests that failed last time',
    () =>
      Effect.gen(function* () {
        yield* xct('--run', 'failing')
        const { stdout, exitCode } = yield* xct('--last-failed', '--run', 'failing')

        expect([
          exitCode,
          stdout.split('\n').filter(line => line.startsWith(' Tests ')),
        ]).toStrictEqual([1, [' Tests     2 failed (2)']])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'narrows --last-failed with filters, and keeps the failures of the tests it did not run',
    () =>
      Effect.gen(function* () {
        yield* xct('--run', 'failing')
        const narrowed = yield* xct('--last-failed', '--run', 'failing', 'ArithmeticTests')
        const all = yield* xct('--last-failed', '--run', 'failing')

        expect(
          [narrowed, all].map(({ stdout }) =>
            stdout.split('\n').filter(line => line.startsWith(' Tests ')),
          ),
        ).toStrictEqual([[' Tests     1 failed (1)'], [' Tests     2 failed (2)']])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'says there is no failed test to run with --last-failed after a run that passed, and exits with 0',
    () =>
      Effect.gen(function* () {
        yield* xct('--run', 'sample')
        const { stdout, stderr, exitCode } = yield* xct('--last-failed', '--run', 'sample')

        expect([exitCode, stdout, stderr]).toStrictEqual([0, '', 'no failed test to run\n'])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes the line coverage of the code targets after the report of a run whose coverage is enabled',
    () =>
      Effect.gen(function* () {
        const { stdout } = yield* xct('--run', 'covered')

        expect(coverageRowsOf(stdout)).toStrictEqual([
          'Target       | % Lines | Lines',
          'All targets  |     100 | 1/1',
          ' Sample      |     100 | 1/1',
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes the line coverage of only the targets coverage.targets names',
    () =>
      Effect.gen(function* () {
        const { stdout } = yield* xct('--run', 'undercovered')

        expect(coverageRowsOf(stdout).map(line => line.split('|')[0]?.trim())).toStrictEqual([
          'Target',
          'All targets',
          'SampleTests',
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'fails a run whose tests passed but covered fewer lines than its coverage.lines, and says so',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--run', 'undercovered')
        const lines = stdout.split('\n')

        expect([
          exitCode,
          lines.some(line => line.startsWith('× undercovered · mac')),
          lines.includes(
            'ERROR: Coverage for lines (65.71%) does not meet the threshold of coverage.lines (90%)',
          ),
        ]).toStrictEqual([1, true, true])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'does not check coverage.lines when a filter ran only some of the tests',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--run', 'undercovered', 'ArithmeticTests')

        expect([
          exitCode,
          stdout.includes(' coverage.lines (90%) not checked: only some of the chosen tests ran'),
        ]).toStrictEqual([0, true])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'measures line coverage with --coverage of a run whose coverage is not enabled',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--coverage', '--run', 'sample')

        expect([exitCode, stdout.includes(' Sample      |     100 | 1/1')]).toStrictEqual([0, true])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes with --reporter minimal only the counts of a run that passed',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--reporter', 'minimal', '--run', 'sample')

        expect([exitCode, stdout]).toStrictEqual([0, '\n Tests     8 passed | 2 skipped (10)\n'])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes with --reporter minimal what failed and how to run it again, with no suite lines and no duration',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct('--reporter', 'minimal', '--run', 'failing')
        const lines = stdout.split('\n')

        expect([
          exitCode,
          lines.filter(line => line.startsWith('FAIL ')),
          lines.filter(line => line.startsWith(' rerun: ')),
          lines.some(line => line.startsWith(' Duration') || line.includes(' |failing · mac| ')),
        ]).toStrictEqual([
          1,
          [
            'FAIL SampleTests/ArithmeticTests/testFailsOnPurpose()',
            'FAIL SampleTests/Addition/failsOnPurpose()',
          ],
          [' rerun: xct --last-failed'],
          false,
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes with --reporter json one JSON document of the runs to .xct/json/output.json, as vitest writes .vitest/json/output.json, and says where',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        yield* fileSystem.remove(SAMPLE_REPORTS, { recursive: true, force: true })
        const { stdout, exitCode } = yield* xct('--reporter', 'json', '--run', 'failing')
        const document = JSON.parse(
          yield* fileSystem.readFileString(`${SAMPLE_REPORTS}/json/output.json`),
        )

        expect([
          exitCode,
          stdout,
          document.success,
          [document.numTotalTests, document.numFailedTests, document.numPendingTests],
          document.testResults.map((result: { name: string; status: string }) => [
            result.name,
            result.status,
          ]),
          document.testResults[0].assertionResults
            .filter((result: { status: string }) => result.status === 'failed')
            .map(
              (result: {
                fullName: string
                meta: { issues: ReadonlyArray<{ file: string; line: number }> }
              }) => [
                result.fullName,
                result.meta.issues.map(
                  issue => `${issue.file.split('/Fixtures/Sample/')[1]}:${issue.line}`,
                ),
              ],
            ),
        ]).toStrictEqual([
          1,
          `JSON report written to ${SAMPLE_REPORTS}/json/output.json\n`,
          false,
          [10, 2, 2],
          [['failing · mac', 'failed']],
          [
            [
              'SampleTests ArithmeticTests testFailsOnPurpose()',
              ['Tests/SampleTests/ArithmeticTests.swift:7'],
            ],
            [
              'SampleTests Addition failsOnPurpose()',
              ['Tests/SampleTests/SwiftTestingTests.swift:8'],
            ],
          ],
        ])
      }).pipe(Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes with --reporter junit JUnit XML to .xct/junit/output.xml as vitest writes it: a testsuite per run, a testcase per test with its failure or skipped',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        yield* fileSystem.remove(SAMPLE_REPORTS, { recursive: true, force: true })
        const { stdout, exitCode } = yield* xct('--reporter', 'junit', '--run', 'failing')
        const lines = blankVarying(
          yield* fileSystem.readFileString(`${SAMPLE_REPORTS}/junit/output.xml`),
        ).split('\n')

        expect([
          exitCode,
          stdout,
          lines.slice(0, 3),
          lines.filter(line => line.startsWith('        <testcase ')).length,
          lines.filter(line => line.startsWith('            <failure ')),
          lines.filter(line => line === '            <skipped/>').length,
        ]).toStrictEqual([
          1,
          `JUNIT report written to ${SAMPLE_REPORTS}/junit/output.xml\n`,
          [
            '<?xml version="1.0" encoding="UTF-8" ?>',
            '<testsuites name="xct tests" tests="10" failures="2" errors="0" time="">',
            '    <testsuite name="failing · mac" timestamp="" hostname="" tests="10" failures="2" errors="0" skipped="2" time="">',
          ],
          10,
          [
            '            <failure message="XCTAssertEqual failed: (&quot;4&quot;) is not equal to (&quot;5&quot;) - two and two">',
            '            <failure message="Expectation failed: Sample.add(1, 1) == 3',
          ],
          2,
        ])
      }).pipe(Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'gives every chosen reporter the runs: the report, json to .xct, and junit to the file --output-file names, each saying where it wrote',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const file = `${yield* fileSystem.makeTempDirectoryScoped()}/reports/junit.xml`
        const { stdout, exitCode } = yield* xct(
          '--reporter',
          'default',
          '--reporter',
          'json',
          '--reporter',
          'junit',
          '--output-file',
          `junit=${file}`,
          '--run',
          'failing',
        )
        const lines = stdout.split('\n')

        expect([
          exitCode,
          lines.filter(line => line.startsWith(' Tests')),
          lines.slice(-3),
          JSON.parse(yield* fileSystem.readFileString(`${SAMPLE_REPORTS}/json/output.json`))
            .numTotalTests,
          blankVarying(yield* fileSystem.readFileString(file)).split('\n')[1],
        ]).toStrictEqual([
          1,
          [' Tests     2 failed | 6 passed | 2 skipped (10)'],
          [
            `JSON report written to ${SAMPLE_REPORTS}/json/output.json`,
            `JUNIT report written to ${file}`,
            '',
          ],
          10,
          '<testsuites name="xct tests" tests="10" failures="2" errors="0" time="">',
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes each failure as a GitHub Actions annotation on GitHub Actions when no reporter is named, its path relative to the workspace, as vitest does, and none when one is',
    () =>
      Effect.gen(function* () {
        const onGitHubActions = {
          directory: SAMPLE,
          env: { GITHUB_ACTIONS: 'true', GITHUB_WORKSPACE: REPOSITORY },
        }
        const unnamed = yield* xctWith(onGitHubActions, ['--run', 'failing'])
        const named = yield* xctWith(onGitHubActions, ['--reporter', 'default', '--run', 'failing'])

        expect([
          unnamed.exitCode,
          unnamed.stdout.split('\n').filter(line => line.startsWith('::')),
          unnamed.stdout.includes(' Tests     2 failed | 6 passed | 2 skipped (10)'),
          named.stdout.includes('::error'),
        ]).toStrictEqual([
          1,
          [
            '::error file=Fixtures/Sample/Tests/SampleTests/ArithmeticTests.swift,line=7,title=[failing · mac] SampleTests > ArithmeticTests > testFailsOnPurpose()::XCTAssertEqual failed: ("4") is not equal to ("5") - two and two',
            '::error file=Fixtures/Sample/Tests/SampleTests/SwiftTestingTests.swift,line=8,title=[failing · mac] SampleTests > Addition > failsOnPurpose()::Expectation failed: Sample.add(1, 1) == 3%0ASample.add(1, 1) → 2',
          ],
          true,
          false,
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'appends the job summary to GITHUB_STEP_SUMMARY on GitHub Actions as vitest does, with the flaky tests linked to where they failed',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const summary = `${yield* fileSystem.makeTempDirectoryScoped()}/summary.md`
        const onGitHubActions = {
          directory: SAMPLE,
          env: {
            GITHUB_ACTIONS: 'true',
            GITHUB_WORKSPACE: REPOSITORY,
            GITHUB_STEP_SUMMARY: summary,
            GITHUB_REPOSITORY: 'isnifer/xct',
            GITHUB_SHA: 'abc123',
          },
        }
        yield* xctWith(onGitHubActions, ['--run', 'failing'])
        yield* xctWith(onGitHubActions, ['--run', 'flaky'])

        expect(
          (yield* fileSystem.readFileString(summary))
            .split('\n')
            .filter(line => line.startsWith('- ') || line.startsWith('#')),
        ).toStrictEqual([
          '## xct Test Report',
          '### Summary',
          '- **Test Files**: ❌ **1 failure** · 1 total',
          '- **Test Results**: ❌ **2 failures** · ✅ **6 passes** · 8 total',
          '- **Other**: 2 skips · 2 total',
          '## xct Test Report',
          '### Summary',
          '- **Test Files**: ✅ **1 pass** · 1 total',
          expect.stringMatching(/^- \*\*Test Results\*\*: ✅ \*\*\d+ passes\*\* · \d+ total$/),
          expect.stringMatching(/^- \*\*Other\*\*: /),
          '### Flaky Tests',
          '##### `flaky · mac` (1 flaky tests)',
          expect.stringMatching(
            /^- \[`SampleTests > FlakyTests > testPassesOnRetry\(\)`\]\(https:\/\/github\.com\/isnifer\/xct\/blob\/abc123\/Fixtures\/Sample\/Tests\/SampleTests\/FlakyTests\.swift#L\d+\) \(\*\*passed on retry 1 out of 1\*\*\)$/,
          ),
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'lists with xct list the tests of the chosen run, one per line, labeled with the run as vitest labels a project, and says on standard error what it does',
    () =>
      Effect.gen(function* () {
        const { stdout, stderr, exitCode } = yield* xct('list', '--run', 'sample')

        expect([exitCode, stdout, stderr]).toStrictEqual([
          0,
          [
            '[sample · mac] SampleTests/Addition/Nested/addsNegative()',
            '[sample · mac] SampleTests/Addition/addsArguments(value:)',
            '[sample · mac] SampleTests/Addition/addsZero()',
            '[sample · mac] SampleTests/Addition/disabled()',
            '[sample · mac] SampleTests/Addition/failsOnPurpose()',
            '[sample · mac] SampleTests/ArithmeticTests/testAdds()',
            '[sample · mac] SampleTests/ArithmeticTests/testFailsOnPurpose()',
            '[sample · mac] SampleTests/ArithmeticTests/testSkips()',
            '[sample · mac] SampleTests/ArithmeticTests/testTakesTime()',
            '[sample · mac] SampleTests/FlakyTests/testPassesOnRetry()',
            '',
          ].join('\n'),
          'building each chosen run to list its tests…\n',
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'keeps with xct list only the identifiers a filter matches, on the device --device names',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xct(
          'list',
          '--run',
          'sample',
          '--device',
          'mac',
          'ArithmeticTests/test',
        )

        expect([exitCode, stdout.split('\n')]).toStrictEqual([
          0,
          [
            '[sample · mac] SampleTests/ArithmeticTests/testAdds()',
            '[sample · mac] SampleTests/ArithmeticTests/testFailsOnPurpose()',
            '[sample · mac] SampleTests/ArithmeticTests/testSkips()',
            '[sample · mac] SampleTests/ArithmeticTests/testTakesTime()',
            '',
          ],
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'prints with xct list --json the tests as JSON, as vitest list does, and writes it to the file --json=<path> names',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const file = `${yield* fileSystem.makeTempDirectoryScoped()}/lists/tests.json`
        const printed = yield* xct('list', '--run', 'sample', '--json', 'ArithmeticTests/testAdds')
        const written = yield* xct(
          'list',
          '--run',
          'sample',
          `--json=${file}`,
          'ArithmeticTests/testAdds',
        )
        const expected = [
          { name: 'SampleTests/ArithmeticTests/testAdds()', projectName: 'sample · mac' },
        ]

        expect([
          printed.exitCode,
          JSON.parse(printed.stdout),
          written.exitCode,
          written.stdout,
          JSON.parse(yield* fileSystem.readFileString(file)),
        ]).toStrictEqual([0, expected, 0, '', expected])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'reports a build that refuses an argument after -- as a failed build, when it lists and when it runs, and exits with 2',
    () =>
      Effect.gen(function* () {
        const outcomes = yield* Effect.forEach(
          [['list'], []],
          command =>
            Effect.map(
              xct(...command, '--run', 'sample', '--', '-notAnOption'),
              ({ stdout, stderr, exitCode }) => [
                exitCode,
                `${stdout}${stderr}`.includes('BUILD FAILED sample · mac'),
                `${stdout}${stderr}`.includes(" × invalid option '-notAnOption'"),
              ],
            ),
          { concurrency: 1 },
        )

        expect(outcomes).toStrictEqual([
          [2, true, true],
          [2, true, true],
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'says with xct doctor that a configuration is ready: Xcode, each simulator and its runtime, each run and its scheme, and exits with 0',
    () =>
      Effect.gen(function* () {
        const { stdout, exitCode } = yield* xctIn(APP, 'doctor')

        expect([exitCode, stdout.split('\n')]).toStrictEqual([
          0,
          [
            ` ${resolve(APP)}/xct.config.ts`,
            ' ✓ xct.config.ts: is a valid configuration',
            expect.stringMatching(/^ ✓ Xcode: Xcode \d+/),
            expect.stringMatching(
              /^ ✓ device apple-tv: simulator Apple TV 4K \(3rd generation\) · tvOS \d+/,
            ),
            expect.stringMatching(/^ ✓ device iphone: simulator iPhone 18 Pro · iOS \d+/),
            ' ✓ run ui: App on iphone, apple-tv',
            ' ✓ run ui-failing: App on iphone, apple-tv',
            '',
            ' ready',
            '',
          ],
        ])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'says with xct doctor what this Mac lacks of a configuration, warns of a device no run tests on, and exits with 78',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const project = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        yield* fileSystem.makeDirectory(`${project}/Empty`)
        yield* fileSystem.writeFileString(
          `${project}/xct.config.ts`,
          `export default {
  macs: { mac: {}, studio: {} },
  simulators: { ghost: { platform: 'iOS', model: 'iPhone 1' } },
  physicalDevices: { phone: { platform: 'iOS', udid: '00000000-0000000000000000' } },
  runs: [
    { name: 'gone', project: 'Gone.xcodeproj', scheme: 'App', devices: ['mac', 'ghost', 'phone'] },
    { name: 'nope', package: '${resolve(SAMPLE)}', scheme: 'Nope', devices: ['mac'] },
    { name: 'empty', package: 'Empty', devices: ['mac'] },
  ],
}
`,
        )
        const { stdout, exitCode } = yield* xctIn(project, 'doctor')

        expect([exitCode, stdout.split('\n').slice(3)]).toStrictEqual([
          78,
          [
            expect.stringMatching(
              /^ × device ghost: no iOS runtime has the model "iPhone 1"; set model to one of: /,
            ),
            ' ✓ device mac: this Mac',
            ' × device phone: 00000000-0000000000000000 is not paired with this Mac: pair it in Xcode > Window > Devices and Simulators, or fix the udid (xcrun devicectl list devices shows the paired ones)',
            " ! device studio: no run tests on it: add it to a run's devices, or remove it",
            ' ✓ device studio: this Mac',
            ` × run gone: ${project}/Gone.xcodeproj does not exist; paths are relative to xct.config.ts`,
            expect.stringMatching(/^ × run nope: no scheme "Nope"; there are: .*Sample/),
            expect.stringMatching(
              new RegExp(`^ × run empty: cannot list the schemes in ${project}/Empty: `),
            ),
            '',
            ' 5 problems',
            '',
          ],
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'says with xct doctor that a configuration is not valid, or that there is none, and exits with 78',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const invalid = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        yield* fileSystem.writeFileString(
          `${invalid}/xct.config.ts`,
          "export default { macs: { mac: {} }, runs: [{ name: 'Bad Name', devices: ['mac'] }] }\n",
        )
        const refused = yield* xctIn(invalid, 'doctor')
        const missing = yield* xctIn(yield* fileSystem.makeTempDirectoryScoped(), 'doctor')

        expect([
          refused.exitCode,
          refused.stdout.split('\n')[1],
          refused.stdout.trimEnd().split('\n').at(-1),
          missing.exitCode,
          missing.stderr.includes('no xct.config.ts in'),
        ]).toStrictEqual([
          78,
          ` × xct.config.ts: ${invalid}/xct.config.ts is not a valid configuration:`,
          ' 1 problem',
          78,
          true,
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'tells the state of the run on the terminal tab in OSC 7501, a retried test by its last attempt, and writes none into a pipe',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const capture = `${yield* fileSystem.makeTempDirectoryScoped()}/terminal.txt`
        const rawStdout = (command: string, args: ReadonlyArray<string>) =>
          Effect.flatMap(
            spawner.spawn(
              ChildProcess.make(command, args, {
                cwd: SAMPLE,
                env: { TERM: 'xterm-256color' },
                extendEnv: true,
                stdin: 'ignore',
              }),
            ),
            handle => Stream.mkString(Stream.decodeText(handle.stdout)),
          )
        const piped = yield* rawStdout(`${import.meta.dirname}/../dist/xct`, ['--run', 'flaky'])
        yield* rawStdout('script', [
          '-q',
          capture,
          `${import.meta.dirname}/../dist/xct`,
          '--run',
          'flaky',
        ])
        const reports = [
          ...(yield* fileSystem.readFileString(capture)).matchAll(
            /\u001B\]7501;state=(\w+):app=xct:msg=([\w+/=]+)\u001B\\/g,
          ),
        ].map(([, state, message]) => `${state} ${Buffer.from(message, 'base64').toString()}`)

        expect([
          piped.includes('\u001B]7501'),
          reports.slice(0, 2),
          reports.slice(2, -2).every(report => report.startsWith('working flaky · mac: ')),
          reports.includes('working flaky · mac: 1 failed, 3 passed'),
          reports.slice(-2),
        ]).toStrictEqual([
          false,
          ['working flaky · mac: starting', 'working flaky · mac: building'],
          true,
          true,
          ['done flaky · mac: 8 passed', 'done 8 passed'],
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'stops with the folder it cannot write and why, before building, and exits with 74',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const project = yield* copySample
        const caches = `${XCT_CACHES}/${projectArtifactsFolder(project)}`
        yield* Effect.acquireRelease(
          fileSystem
            .makeDirectory(caches, { recursive: true })
            .pipe(Effect.andThen(fileSystem.chmod(caches, 0o555))),
          () =>
            fileSystem
              .chmod(caches, 0o755)
              .pipe(Effect.andThen(fileSystem.remove(caches, { recursive: true })), Effect.orDie),
        )

        const { stdout, stderr, exitCode } = yield* xctIn(project, '--run', 'sample')

        expect([exitCode, stdout, stderr]).toStrictEqual([
          74,
          '',
          `\nERROR\n  cannot write ${caches}/sample-mac: EACCES: permission denied, mkdir '${caches}/sample-mac'\n`,
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'stops with the log it cannot write once the disk fills up while the tests run, leaves no xcodebuild running, and exits with 74',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const project = yield* copySample
        const scratch = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        const volume = `${scratch}/volume`
        const derivedData = `${scratch}/DerivedData`
        yield* Effect.acquireRelease(
          Effect.all(
            [
              spawner.exitCode(
                ChildProcess.make('hdiutil', [
                  'create',
                  '-size',
                  '100m',
                  '-fs',
                  'APFS',
                  '-volname',
                  'xct-full-disk',
                  '-quiet',
                  `${scratch}/volume.dmg`,
                ]),
              ),
              spawner.exitCode(
                ChildProcess.make('hdiutil', [
                  'attach',
                  `${scratch}/volume.dmg`,
                  '-nobrowse',
                  '-quiet',
                  '-mountpoint',
                  volume,
                ]),
              ),
            ],
            { concurrency: 1 },
          ),
          () =>
            spawner
              .exitCode(ChildProcess.make('hdiutil', ['detach', volume, '-force', '-quiet']))
              .pipe(Effect.orDie),
        )
        const caches = `${XCT_CACHES}/${projectArtifactsFolder(project)}`
        yield* fileSystem.makeDirectory(`${volume}/project`)
        yield* fileSystem.makeDirectory(derivedData)
        yield* fileSystem.symlink(derivedData, `${volume}/project/DerivedData`)
        yield* Effect.acquireRelease(fileSystem.symlink(`${volume}/project`, caches), () =>
          fileSystem.remove(caches).pipe(Effect.orDie),
        )
        const testing = `test-without-building.*${caches}/DerivedData`

        const running = yield* spawner.spawn(
          ChildProcess.make(`${import.meta.dirname}/../dist/xct`, ['--run', 'slow'], {
            cwd: project,
          }),
        )
        const stderr = yield* Stream.mkString(Stream.decodeText(running.stderr)).pipe(
          Effect.forkScoped,
        )
        yield* spawner.exitCode(ChildProcess.make('pgrep', ['-f', testing])).pipe(
          Effect.repeat({
            until: code => code === 0,
            schedule: Schedule.spaced('200 millis'),
            times: 600,
          }),
          TestClock.withLive,
        )
        yield* TestClock.withLive(Effect.sleep(FILL_AFTER_TESTS_START))
        yield* Effect.forEach(
          [1_048_576, 4096, 512],
          blockSize =>
            spawner.exitCode(
              ChildProcess.make('dd', [
                'if=/dev/zero',
                `of=${volume}/filler-${blockSize}`,
                `bs=${blockSize}`,
              ]),
            ),
          { concurrency: 1 },
        )
        const exitCode = yield* running.exitCode

        expect([
          exitCode,
          stripVTControlCharacters(yield* Fiber.join(stderr)),
          yield* spawner.exitCode(ChildProcess.make('pgrep', ['-f', testing])),
        ]).toStrictEqual([
          74,
          expect.stringMatching(
            new RegExp(
              `^\\nERROR\\n  cannot write ${caches}/[\\w./-]+: ENOSPC: no space left on device`,
            ),
          ),
          1,
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'fails the run with what xcresulttool said when xcodebuild was killed before it finished its result bundle, and exits with 1',
    () =>
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const project = yield* copySample
        const testing = `test-without-building.*${XCT_CACHES}/${projectArtifactsFolder(project)}/DerivedData`

        const running = yield* spawner.spawn(
          ChildProcess.make(`${import.meta.dirname}/../dist/xct`, ['--run', 'slow'], {
            cwd: project,
          }),
        )
        const stdout = yield* Stream.mkString(Stream.decodeText(running.stdout)).pipe(
          Effect.forkScoped,
        )
        const stderr = yield* Stream.mkString(Stream.decodeText(running.stderr)).pipe(
          Effect.forkScoped,
        )
        yield* spawner.exitCode(ChildProcess.make('pgrep', ['-f', testing])).pipe(
          Effect.repeat({
            until: code => code === 0,
            schedule: Schedule.spaced('200 millis'),
            times: 600,
          }),
          TestClock.withLive,
        )
        yield* spawner.exitCode(ChildProcess.make('pkill', ['-KILL', '-f', testing]))
        const exitCode = yield* running.exitCode

        expect([
          exitCode,
          stripVTControlCharacters(yield* Fiber.join(stdout)),
          yield* Fiber.join(stderr),
        ]).toStrictEqual([
          1,
          expect.stringContaining('xcrun xcresulttool get test-results exited with 64: Error: '),
          '',
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'writes with xct init the configuration of the picked package and device, checks it as xct doctor does, and exits with 0',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const project = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        yield* fileSystem.copyFile(`${SAMPLE}/Package.swift`, `${project}/Package.swift`)
        yield* fileSystem.copy(`${SAMPLE}/Sources`, `${project}/Sources`)
        yield* fileSystem.copy(`${SAMPLE}/Tests`, `${project}/Tests`)
        const answers = [
          { question: 'Test which?', keys: '\r' },
          { question: 'Test on?', keys: 'jj \r' },
        ]
        const { stdout, exitCode } = yield* Effect.promise(async () => {
          const initializing = Bun.spawn([`${import.meta.dirname}/../dist/xct`, 'init'], {
            cwd: project,
            stdin: 'pipe',
            stdout: 'pipe',
          })
          const decoder = new TextDecoder()
          let output = ''
          for await (const chunk of initializing.stdout) {
            output += decoder.decode(chunk, { stream: true })
            const [next] = answers
            if (next !== undefined && output.includes(next.question)) {
              answers.shift()
              await initializing.stdin.write(next.keys)
              await initializing.stdin.flush()
            }
          }
          return { stdout: stripVTControlCharacters(output), exitCode: await initializing.exited }
        })

        expect([
          exitCode,
          yield* fileSystem.readFileString(`${project}/xct.config.ts`),
          stdout.slice(stdout.indexOf('\nwrote ')).split('\n'),
        ]).toStrictEqual([
          0,
          `import { defineConfig } from '@isnifer/xct'

export default defineConfig({
  macs: { mac: {} },
  runs: [
    { name: 'sample', scheme: 'Sample', devices: ['mac'] },
  ],
})
`,
          [
            '',
            `wrote ${project}/xct.config.ts; simulator settings, workers, retry and coverage: see https://github.com/isnifer/xct/blob/master/docs/configuration.md`,
            '',
            ` ${project}/xct.config.ts`,
            ' ✓ xct.config.ts: is a valid configuration',
            expect.stringMatching(/^ ✓ Xcode: Xcode \d+/),
            ' ✓ device mac: this Mac',
            ' ✓ run sample: Sample on mac',
            '',
            ' ready',
            '',
          ],
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'refuses with xct init to write over a configuration or where nothing is to test, asking nothing, and exits with 78',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const empty = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        const existing = yield* xct('init')
        const nothing = yield* xctIn(empty, 'init')

        expect([existing, nothing]).toStrictEqual([
          {
            stdout: '',
            stderr: `\nERROR\n  ${resolve(SAMPLE)}/xct.config.ts exists: edit it, or delete it to start over\n`,
            exitCode: 78,
          },
          {
            stdout: '',
            stderr: `\nERROR\n  no Xcode project, workspace or Package.swift in ${empty} or the two levels below it: run xct init where the tests are\n`,
            exitCode: 78,
          },
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'installs the skill into the agents found, again changes nothing, and removes it, again removing nothing',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const home = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        yield* fileSystem.makeDirectory(`${home}/.claude`)
        const skill = (...args: ReadonlyArray<string>) =>
          xctWith({ directory: home, env: agentsHome(home) }, ['skill', ...args])
        const before = yield* skill('status')
        const setUps = [yield* skill('setup'), yield* skill('setup')]
        const installed = yield* fileSystem.readFileString(`${home}/.claude/skills/xct/SKILL.md`)
        const shown = yield* skill('show')
        const after = yield* skill('status')
        const removals = [yield* skill('remove'), yield* skill('remove')]

        expect([
          before,
          setUps,
          installed,
          after.stdout,
          removals,
          yield* fileSystem.exists(`${home}/.claude/skills/xct`),
        ]).toStrictEqual([
          {
            stdout: [
              'Claude Code (found)   missing   ~/.claude/skills/xct',
              'Codex (not found)     missing   ~/.agents/skills/xct',
              'OpenCode (not found)  missing   ~/.agents/skills/xct',
              'Pi (not found)        missing   ~/.agents/skills/xct',
              '',
              'Run "xct skill setup" to install or update the skill.',
              '',
            ].join('\n'),
            stderr: '',
            exitCode: 0,
          },
          [
            { stdout: 'created    ~/.claude/skills/xct  Claude Code\n', stderr: '', exitCode: 0 },
            { stdout: 'unchanged  ~/.claude/skills/xct  Claude Code\n', stderr: '', exitCode: 0 },
          ],
          `${shown.stdout.trimEnd()}\n\n<!-- Installed by "xct skill setup". Remove it with "xct skill remove". -->\n`,
          expect.stringContaining('Claude Code (found)   current   ~/.claude/skills/xct\n'),
          [
            { stdout: 'removed    ~/.claude/skills/xct  Claude Code\n', stderr: '', exitCode: 0 },
            { stdout: 'no skill of xct to remove\n', stderr: '', exitCode: 0 },
          ],
          false,
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )

  it.effect.skipIf(isOff)(
    'leaves a skill named xct that xct did not install, exits with 1, and replaces it with --force',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const home = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        yield* fileSystem.makeDirectory(`${home}/.agents/skills/xct`, { recursive: true })
        yield* fileSystem.writeFileString(`${home}/.agents/skills/xct/SKILL.md`, 'my own xct\n')
        const skill = (...args: ReadonlyArray<string>) =>
          xctWith({ directory: home, env: agentsHome(home) }, ['skill', ...args])

        expect([
          yield* skill('setup'),
          yield* skill('remove', '--agent', 'codex'),
          yield* skill('setup', '--agent', 'codex', '--force'),
        ]).toStrictEqual([
          {
            stdout:
              'kept       ~/.agents/skills/xct  no agent found: the directory most agents read\n',
            stderr:
              '\nERROR\n  ~/.agents/skills/xct not installed by xct, so left alone: run again with --force to replace it\n',
            exitCode: 1,
          },
          { stdout: 'kept       ~/.agents/skills/xct  Codex\n', stderr: '', exitCode: 0 },
          { stdout: 'updated    ~/.agents/skills/xct  Codex\n', stderr: '', exitCode: 0 },
        ])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )

  it.effect.skipIf(isOff)(
    'refuses an --output-file of another kind or of a reporter not chosen, and exits with 1',
    () =>
      Effect.gen(function* () {
        const refusals = [
          {
            args: ['--reporter', 'json', '--output-file', 'html=report.html'],
            message:
              'Invalid value for flag --output-file: "html=report.html". Expected: json=<path> or junit=<path>',
          },
          {
            args: ['--output-file', 'json=report.json'],
            message: '--output-file json=<path> needs --reporter json',
          },
        ]
        const outcomes = yield* Effect.forEach(
          refusals,
          ({ args, message }) =>
            Effect.map(xct(...args, '--run', 'sample'), ({ stdout, stderr, exitCode }) => [
              exitCode,
              `${stdout}${stderr}`.includes(message),
            ]),
          { concurrency: 1 },
        )

        expect(outcomes).toStrictEqual(refusals.map(() => [1, true]))
      }),
  )

  it.effect.skipIf(isOff)('refuses --iterations under 2 and exits with 1', () =>
    Effect.gen(function* () {
      const { stdout, stderr, exitCode } = yield* xct('--iterations', '1', '--run', 'sample')

      expect([
        exitCode,
        `${stdout}${stderr}`.includes('Invalid value for flag --iterations: "1"'),
      ]).toStrictEqual([1, true])
    }),
  )

  it.effect.skipIf(isOff)('refuses a negative --retry and exits with 1', () =>
    Effect.gen(function* () {
      const { stdout, stderr, exitCode } = yield* xct('--retry', '-1', '--run', 'flaky')

      expect([
        exitCode,
        `${stdout}${stderr}`.includes('Invalid value for flag --retry: "-1"'),
      ]).toStrictEqual([1, true])
    }),
  )

  it.effect.skipIf(isOff)(
    'refuses a run the configuration does not have, naming the runs it has, and exits with 78',
    () =>
      Effect.gen(function* () {
        const { stdout, stderr, exitCode } = yield* xct('--run', 'nope')

        expect([
          exitCode,
          `${stdout}${stderr}`.includes(
            'no run "nope"; runs: sample, failing, failing-then-slow, slow, slow-to-stop, flaky, covered, undercovered',
          ),
        ]).toStrictEqual([78, true])
      }),
    BUILD_AND_TEST_TIMEOUT,
  )

  it.effect.skipIf(isOff)(
    'quits xct sim cleanly when its terminal hangs up, as Rex does when it closes the pane',
    () =>
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const handle = yield* spawner.spawn(
          ChildProcess.make(`${import.meta.dirname}/../dist/xct`, ['sim', 'apple-tv'], {
            cwd: APP,
          }),
        )
        const waiting = yield* Deferred.make<void>()
        const stdout = yield* handle.stdout.pipe(
          Stream.decodeText,
          Stream.tap(text =>
            text.includes('apple-tv: waiting for')
              ? Deferred.succeed(waiting, undefined)
              : Effect.void,
          ),
          Stream.mkString,
          Effect.forkChild,
        )
        yield* Deferred.await(waiting)
        process.kill(Number(handle.pid), 'SIGHUP')

        expect([
          yield* handle.exitCode,
          (yield* Fiber.join(stdout)).endsWith(SHOW_CURSOR),
        ]).toStrictEqual([0, true])
      }).pipe(Effect.provide(BunServices.layer)),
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

  it.effect.skipIf(isOff)(
    'leaves no xct-* entry in TMPDIR after a passing run, a failing run and an interrupted run',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const tempDir = yield* fileSystem.realPath(yield* fileSystem.makeTempDirectoryScoped())
        const env = { ...process.env, TMPDIR: tempDir }
        const binary = `${import.meta.dirname}/../dist/xct`

        const passed = yield* spawner.exitCode(
          ChildProcess.make(binary, ['--run', 'sample'], { cwd: SAMPLE, env }),
        )
        const failed = yield* spawner.exitCode(
          ChildProcess.make(binary, ['--run', 'failing'], { cwd: SAMPLE, env }),
        )

        const running = yield* spawner.spawn(
          ChildProcess.make(binary, ['--run', 'slow', '--reporter', 'verbose'], {
            cwd: SAMPLE,
            env,
          }),
        )
        const firstTest = yield* Deferred.make<void>()
        const stdout = yield* running.stdout.pipe(
          Stream.decodeText,
          Stream.tap(text =>
            text.includes(' ✓ ') ? Deferred.succeed(firstTest, undefined) : Effect.void,
          ),
          Stream.mkString,
          Effect.forkChild,
        )
        yield* Deferred.await(firstTest)
        process.kill(-Number(running.pid), 'SIGINT')
        const interrupted = yield* running.exitCode
        yield* Fiber.join(stdout)

        const leftovers = (yield* fileSystem.readDirectory(tempDir)).filter(entry =>
          entry.startsWith('xct-'),
        )

        expect([passed, failed, interrupted, leftovers]).toStrictEqual([0, 1, 130, []])
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    BUILD_AND_TEST_TIMEOUT,
  )
})
