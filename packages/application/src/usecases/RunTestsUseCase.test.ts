import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import LiveProgressLost from '@xct/domain/events/LiveProgressLost'
import RunBuilding from '@xct/domain/events/RunBuilding'
import type RunEvent from '@xct/domain/events/RunEvent'
import RunFinished from '@xct/domain/events/RunFinished'
import RunsPlanned from '@xct/domain/events/RunsPlanned'
import RunStarted from '@xct/domain/events/RunStarted'
import SimulatorCopyTaken from '@xct/domain/events/SimulatorCopyTaken'
import SimulatorReserved from '@xct/domain/events/SimulatorReserved'
import TestAttempted from '@xct/domain/events/TestAttempted'
import Destination from '@xct/domain/value-objects/Destination'
import Issue from '@xct/domain/value-objects/Issue'
import TargetCoverage from '@xct/domain/value-objects/TargetCoverage'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Cause from 'effect/Cause'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import * as Stream from 'effect/Stream'
import decodeXctConfig from '#application/config/decodeXctConfig'
import NoFailedTestToRun from '#application/errors/NoFailedTestToRun'
import NoScheme from '#application/errors/NoScheme'
import SeveralSchemes from '#application/errors/SeveralSchemes'
import LastFailedTests from '#application/ports/LastFailedTests'
import SchemeCatalog from '#application/ports/SchemeCatalog'
import SimulatorPool from '#application/ports/SimulatorPool'
import TestRunner from '#application/ports/TestRunner'
import XctConfigSource from '#application/ports/XctConfigSource'
import RunnerRequest from '#application/requests/RunnerRequest'
import RunTestsRequest from '#application/requests/RunTestsRequest'
import RunnerStopped from '#application/responses/RunnerStopped'
import RunEvents from '#application/services/RunEvents'
import RunTestsUseCase from './RunTestsUseCase'

const attempt = (identifier: string, status: 'passed' | 'failed') =>
  TestAttempt.make({
    id: TestId.fromIdentifier('SampleTests', identifier),
    status,
    duration: Duration.millis(5),
  })
const configOf = (config: object) => decodeXctConfig(config, '/work/xct.config.ts')
const ONE_RUN = { macs: { mac: {} }, runs: [{ name: 'unit', scheme: 'Sample', devices: ['mac'] }] }
const choice = (runs: ReadonlyArray<string> = []) =>
  RunTestsRequest.make({
    start: '/work/App',
    runs,
    devices: [],
    physical: false,
    bail: 0,
    retry: null,
    repeat: null,
    iterations: null,
    lastFailed: false,
    coverage: false,
    passWithNoTests: false,
    updateSnapshots: false,
    filters: [],
    xcodebuildArgs: [],
  })
const THIS_MAC = Destination.make({ argument: 'platform=macOS', label: 'macOS' })
const unitOnMac = RunnerRequest.make({
  name: 'unit · mac',
  root: '/work',
  folder: 'unit-mac',
  directory: '/work',
  container: null,
  scheme: 'Sample',
  destinations: [THIS_MAC],
  filters: [],
  passesWithNoTests: false,
  updateSnapshots: false,
  iteration: null,
  coverage: false,
  xcodebuildArgs: [],
  testEnvironment: {},
  rerun: null,
})
const byName = (a: { readonly name: string }, b: { readonly name: string }) =>
  a.name.localeCompare(b.name)
const adds = attempt('ArithmeticTests/testAdds()', 'passed')
const subtractsFails = attempt('ArithmeticTests/testSubtracts()', 'failed')
const subtractsPasses = attempt('ArithmeticTests/testSubtracts()', 'passed')
const results = [
  TestResult.make({
    id: subtractsPasses.id,
    status: 'passed',
    duration: Duration.millis(5),
    issues: [
      Issue.make({ message: 'XCTAssertEqual failed: ("3") is not equal to ("4")', location: null }),
    ],
    failedAttempts: 1,
    attachments: [],
  }),
  TestResult.make({
    id: adds.id,
    status: 'passed',
    duration: Duration.millis(5),
    issues: [],
    failedAttempts: 0,
    attachments: [],
  }),
]
const stopped = RunnerStopped.make({
  ending: 'tested',
  buildDuration: Duration.seconds(20),
  testDuration: Duration.seconds(3),
  tests: results,
  errors: [],
  snapshots: [],
  coverage: null,
  log: '/caches/unit-mac/test.log',
})
const unitReport = RunReport.make({
  name: 'unit · mac',
  scheme: 'Sample',
  destination: 'macOS',
  slowTestThreshold: Duration.millis(300),
  passesWithNoTests: false,
  retries: 0,
  iteration: null,
  ...stopped,
  coverage: null,
})

const runTests = (
  outputs: ReadonlyArray<TestAttempt | LiveProgressLost | RunnerStopped>,
  {
    config = ONE_RUN,
    request = choice(),
    schemes = [],
    inUse = [],
    failedBefore = {},
    runner = () => Stream.fromIterable(outputs),
  }: {
    config?: object
    request?: RunTestsRequest
    schemes?: ReadonlyArray<string>
    inUse?: ReadonlyArray<string>
    failedBefore?: Readonly<Record<string, ReadonlyArray<string>>>
    runner?: (
      request: RunnerRequest,
      stop: Effect.Effect<'cancelled' | 'interrupted'>,
    ) => Stream.Stream<TestAttempt | LiveProgressLost | RunnerStopped>
  } = {},
) => {
  const published: Array<RunEvent> = []
  const reserved: Array<{ device: string; taken: ReadonlyArray<string> }> = []
  const handed: Array<RunnerRequest> = []
  const listed: Array<{ directory: string; container: XcodeContainer | null }> = []
  const lastFailed = new Map(
    Object.entries(failedBefore).map(([folder, tests]) => [`/work/${folder}`, tests]),
  )
  const ran = Effect.gen(function* () {
    const useCase = yield* RunTestsUseCase

    return yield* useCase.execute(request, Effect.never)
  }).pipe(
    Effect.provide(
      RunTestsUseCase.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.mock(SchemeCatalog, {
              list: (directory, container) =>
                Effect.sync(() => {
                  listed.push({ directory, container })
                  return schemes
                }),
            }),
            Layer.mock(XctConfigSource, {
              find: () =>
                Effect.map(Effect.orDie(configOf(config)), decoded => ({
                  file: '/work/xct.config.ts',
                  directory: '/work',
                  config: decoded,
                })),
            }),
            Layer.mock(TestRunner, {
              run: (runnerRequest, stop) => {
                handed.push(runnerRequest)
                return runner(runnerRequest, stop)
              },
            }),
            Layer.mock(SimulatorPool, {
              reserve: (device, taken) =>
                Effect.sync(() => {
                  reserved.push({ device: device.name, taken: [...taken] })
                  const simulator = device.simulator ?? device.model
                  const copy = inUse.filter(name => name === simulator).length + taken.length + 1
                  const name = copy === 1 ? simulator : `${simulator} ${copy}`
                  return {
                    udid: `${device.name}-${copy}`,
                    name,
                    destination: Destination.make({
                      argument: `id=${device.name}-${copy}`,
                      label: `${name} · iOS 27.3`,
                    }),
                    copyOf: copy === 1 ? null : simulator,
                  }
                }),
            }),
            Layer.mock(LastFailedTests, {
              read: (root, folder) => Effect.sync(() => lastFailed.get(`${root}/${folder}`) ?? []),
              write: (root, folder, tests) =>
                Effect.sync(() => {
                  lastFailed.set(`${root}/${folder}`, tests)
                }),
            }),
            Layer.mock(RunEvents, {
              publishAll: events => Effect.sync(() => published.push(...events)),
            }),
            Path.layer,
          ),
        ),
      ),
    ),
  )

  return { ran, published, handed, listed, reserved, lastFailed }
}

const failedSubtracts = TestResult.make({
  id: subtractsFails.id,
  status: 'failed',
  duration: Duration.millis(5),
  issues: [Issue.make({ message: 'XCTAssertEqual failed', location: null })],
  failedAttempts: 0,
  attachments: [],
})

describe(RunTestsUseCase, () => {
  it.effect('cancels with bail the runs that test on the other devices meanwhile', () =>
    Effect.gen(function* () {
      const studioTesting = yield* Deferred.make<void>()
      const { ran } = runTests([], {
        config: {
          macs: { mac: {}, studio: {} },
          runs: [{ name: 'unit', scheme: 'Sample', devices: ['mac', 'studio'] }],
        },
        request: RunTestsRequest.make({ ...choice(), bail: 1 }),
        runner: (request, stop) =>
          Stream.concat(
            request.name === 'unit · mac'
              ? Stream.fromEffect(Effect.as(Deferred.await(studioTesting), subtractsFails))
              : Stream.fromEffect(Effect.as(Deferred.succeed(studioTesting, undefined), adds)),
            Stream.fromEffect(
              Effect.map(stop, ending =>
                RunnerStopped.make({
                  ...stopped,
                  ending,
                  tests: request.name === 'unit · mac' ? [failedSubtracts] : [results[1]],
                }),
              ),
            ),
          ),
      })

      const reports = yield* ran

      expect(reports.map(report => [report.name, report.outcome])).toStrictEqual([
        ['unit · mac', 'failed'],
        ['unit · studio', 'cancelled'],
      ])
    }),
  )

  it.effect.each([
    { attempts: [subtractsFails, subtractsPasses], handed: ['unit · mac', 'later · mac'] },
    { attempts: [subtractsFails, subtractsFails], handed: ['unit · mac'] },
  ])(
    'counts toward bail only the last allowed attempt of a retried test: $handed',
    ({ attempts, handed: expected }) =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([], {
          config: {
            macs: { mac: {} },
            runs: ['unit', 'later'].map(name => ({
              name,
              scheme: 'Sample',
              devices: ['mac'],
              retry: 1,
            })),
          },
          request: RunTestsRequest.make({ ...choice(), bail: 1 }),
          runner: request =>
            Stream.concat(
              Stream.fromIterable(request.name === 'unit · mac' ? attempts : []),
              Stream.make(stopped),
            ),
        })

        yield* ran

        expect(handed.map(request => request.name)).toStrictEqual(expected)
      }),
  )

  it.effect('counts a test toward bail once, however many of its attempts failed', () =>
    Effect.gen(function* () {
      const { ran, handed } = runTests([], {
        config: {
          macs: { mac: {} },
          runs: ['unit', 'later'].map(name => ({
            name,
            scheme: 'Sample',
            devices: ['mac'],
            retry: 2,
          })),
        },
        request: RunTestsRequest.make({ ...choice(), bail: 2 }),
        runner: request =>
          Stream.concat(
            Stream.fromIterable(
              request.name === 'unit · mac' ? [subtractsFails, subtractsFails, subtractsFails] : [],
            ),
            Stream.make(stopped),
          ),
      })

      yield* ran

      expect(handed.map(request => request.name)).toStrictEqual(['unit · mac', 'later · mac'])
    }),
  )

  it.effect('stops only once as many tests failed as bail says, counting every run', () =>
    Effect.gen(function* () {
      const { ran, handed } = runTests([], {
        config: {
          macs: { mac: {} },
          runs: ['unit', 'later', 'last'].map(name => ({
            name,
            scheme: 'Sample',
            devices: ['mac'],
          })),
        },
        request: RunTestsRequest.make({ ...choice(), bail: 2 }),
        runner: (request, stop) =>
          Stream.concat(
            Stream.make(subtractsFails),
            Stream.fromEffect(
              Effect.map(
                request.name === 'unit · mac' ? Effect.succeed('tested' as const) : stop,
                ending => RunnerStopped.make({ ...stopped, ending, tests: [failedSubtracts] }),
              ),
            ),
          ),
      })

      yield* ran

      expect(handed.map(request => request.name)).toStrictEqual(['unit · mac', 'later · mac'])
    }),
  )

  it.effect(
    'cancels the run at its first failed test with bail, failed and not interrupted, and reports the later run it kept from starting as cancelled',
    () =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([], {
          config: {
            macs: { mac: {} },
            runs: [
              { name: 'unit', scheme: 'Sample', devices: ['mac'] },
              { name: 'later', scheme: 'Sample', devices: ['mac'] },
            ],
          },
          request: RunTestsRequest.make({ ...choice(), bail: 1 }),
          runner: (_, stop) =>
            Stream.concat(
              Stream.make(subtractsFails),
              Stream.fromEffect(
                Effect.map(stop, ending =>
                  RunnerStopped.make({
                    ...stopped,
                    ending,
                    tests: [failedSubtracts],
                  }),
                ),
              ),
            ),
        })

        const reports = yield* ran

        expect([
          handed.map(request => request.name),
          reports.map(report => [report.name, report.ending, report.outcome, report.log]),
        ]).toStrictEqual([
          ['unit · mac'],
          [
            ['unit · mac', 'cancelled', 'failed', stopped.log],
            ['later · mac', 'cancelled', 'cancelled', null],
          ],
        ])
      }),
  )

  it.effect.each([
    { configured: 0, retry: 2, rerun: { _tag: 'RetryOnFailure', retries: 2 } },
    { configured: 1, retry: 0, rerun: null },
    { configured: 1, retry: null, rerun: { _tag: 'RetryOnFailure', retries: 1 } },
  ] as const)(
    "retries a failed test as many times as --retry says instead of the run's retry: $retry over $configured",
    ({ configured, retry, rerun }) =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([stopped], {
          config: {
            macs: { mac: {} },
            runs: [{ name: 'unit', scheme: 'Sample', devices: ['mac'], retry: configured }],
          },
          request: RunTestsRequest.make({ ...choice(), retry }),
        })

        yield* ran

        expect(handed.map(request => request.rerun)).toStrictEqual([rerun])
      }),
  )

  it.effect(
    "repeats each test until it fails as many times as --repeat says, instead of the run's retry",
    () =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([stopped], {
          config: {
            macs: { mac: {} },
            runs: [{ name: 'unit', scheme: 'Sample', devices: ['mac'], retry: 1 }],
          },
          request: RunTestsRequest.make({ ...choice(), repeat: 3 }),
        })

        yield* ran

        expect(handed.map(request => request.rerun)).toStrictEqual([
          { _tag: 'RepeatUntilFailure', runs: 3 },
        ])
      }),
  )

  it.effect(
    'keeps the failed tests of each run and device: a test this run did not run keeps its failure, one that passed now is dropped',
    () =>
      Effect.gen(function* () {
        const { ran, lastFailed } = runTests([], {
          failedBefore: { 'unit-mac': ['SampleTests/Other/testNotRun()', adds.id.toString()] },
          runner: () =>
            Stream.make(RunnerStopped.make({ ...stopped, tests: [failedSubtracts, results[1]] })),
        })

        yield* ran

        expect(Object.fromEntries(lastFailed)).toStrictEqual({
          '/work/unit-mac': ['SampleTests/Other/testNotRun()', subtractsFails.id.toString()],
        })
      }),
  )

  it.effect('keeps the failure of a test this run skipped, as a stop or XCTSkip ends it', () =>
    Effect.gen(function* () {
      const { ran, lastFailed } = runTests([], {
        failedBefore: { 'unit-mac': [subtractsFails.id.toString()] },
        runner: () =>
          Stream.make(
            RunnerStopped.make({
              ...stopped,
              ending: 'interrupted',
              tests: [TestResult.make({ ...failedSubtracts, status: 'skipped', issues: [] })],
            }),
          ),
      })

      yield* ran

      expect(Object.fromEntries(lastFailed)).toStrictEqual({
        '/work/unit-mac': [subtractsFails.id.toString()],
      })
    }),
  )

  it.effect(
    'runs with --last-failed only the tests that failed last time, only on the devices where they failed, as the filters narrow them',
    () =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([stopped], {
          config: {
            macs: { mac: {}, studio: {} },
            runs: [{ name: 'unit', scheme: 'Sample', devices: ['mac', 'studio'] }],
          },
          request: RunTestsRequest.make({ ...choice(), lastFailed: true, filters: ['Arithmetic'] }),
          failedBefore: {
            'unit-mac': ['SampleTests/StringTests/testJoins()', subtractsFails.id.toString()],
            'unit-studio': ['SampleTests/StringTests/testJoins()'],
          },
        })

        yield* ran

        expect(
          handed.map(request => [request.name, request.filters, request.passesWithNoTests]),
        ).toStrictEqual([['unit · mac', [subtractsFails.id.toString()], true]])
      }),
  )

  it.effect('refuses --last-failed when no chosen test failed last time, and runs nothing', () =>
    Effect.gen(function* () {
      const { ran, handed } = runTests([stopped], {
        request: RunTestsRequest.make({ ...choice(), lastFailed: true }),
        failedBefore: { 'unit-mac': [] },
      })

      expect([yield* Effect.flip(ran), handed]).toStrictEqual([new NoFailedTestToRun(), []])
    }),
  )

  it.effect(
    'runs every chosen run as many times over as --iterations says, each pass in its own iteration',
    () =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([stopped], {
          config: {
            macs: { mac: {} },
            runs: ['unit', 'later'].map(name => ({ name, scheme: 'Sample', devices: ['mac'] })),
          },
          request: RunTestsRequest.make({ ...choice(), iterations: 2 }),
        })

        const reports = yield* ran

        expect([
          handed.map(request => [request.name, request.iteration]),
          reports.map(report => [report.name, report.iteration]),
        ]).toStrictEqual([
          [
            ['unit · mac · iteration 1', 1],
            ['later · mac · iteration 1', 1],
            ['unit · mac · iteration 2', 2],
            ['later · mac · iteration 2', 2],
          ],
          [
            ['unit · mac · iteration 1', 1],
            ['later · mac · iteration 1', 1],
            ['unit · mac · iteration 2', 2],
            ['later · mac · iteration 2', 2],
          ],
        ])
      }),
  )

  it.effect.each([
    { stop: 'interrupted', bail: 0 },
    { stop: 'cancelled', bail: 1 },
  ] as const)('starts no next iteration once a pass was $stop', ({ stop, bail }) =>
    Effect.gen(function* () {
      const { ran, handed } = runTests([], {
        config: ONE_RUN,
        request: RunTestsRequest.make({ ...choice(), iterations: 3, bail }),
        runner: () =>
          Stream.make(
            ...(stop === 'cancelled' ? [subtractsFails] : []),
            RunnerStopped.make({
              ...stopped,
              ending: stop,
              tests: stop === 'cancelled' ? [failedSubtracts] : [],
            }),
          ),
      })

      const reports = yield* ran

      expect([
        handed.map(request => request.name),
        reports.map(report => report.name),
      ]).toStrictEqual([['unit · mac · iteration 1'], ['unit · mac · iteration 1']])
    }),
  )

  it.effect(
    'tells the devices it plans, each run as it starts and builds, each attempt as it finishes, then the report of the results the runner gives at its end',
    () =>
      Effect.gen(function* () {
        const { ran, published } = runTests([subtractsFails, adds, subtractsPasses, stopped])

        const [report] = yield* ran

        expect(report).toStrictEqual(unitReport)
        expect(published).toStrictEqual([
          RunsPlanned.make({ devices: ['mac'] }),
          RunStarted.make({ run: 'unit · mac', device: 'mac' }),
          RunBuilding.make({ run: 'unit · mac' }),
          TestAttempted.make({ run: 'unit · mac', attempt: subtractsFails }),
          TestAttempted.make({ run: 'unit · mac', attempt: adds }),
          TestAttempted.make({ run: 'unit · mac', attempt: subtractsPasses }),
          RunFinished.make({ report }),
        ])
      }),
  )

  it.effect('tells every device of the chosen runs once before any run starts on one', () =>
    Effect.gen(function* () {
      const { ran, published } = runTests([stopped], {
        config: {
          macs: { mac: {}, studio: {} },
          runs: [
            { name: 'unit', scheme: 'Sample', devices: ['studio', 'mac'] },
            { name: 'later', scheme: 'Sample', devices: ['studio'] },
          ],
        },
      })

      yield* ran

      expect([
        published[0],
        published
          .flatMap(event => (event._tag === 'RunStarted' ? [event] : []))
          .toSorted((a, b) => a.run.localeCompare(b.run)),
      ]).toStrictEqual([
        RunsPlanned.make({ devices: ['studio', 'mac'] }),
        [
          RunStarted.make({ run: 'later · studio', device: 'studio' }),
          RunStarted.make({ run: 'unit · mac', device: 'mac' }),
          RunStarted.make({ run: 'unit · studio', device: 'studio' }),
        ],
      ])
    }),
  )

  it.effect(
    'tells that the live progress is lost, and still reports the results the runner gives at its end',
    () =>
      Effect.gen(function* () {
        const lost = LiveProgressLost.make({ reason: 'testFinished is read by its own schema' })
        const { ran, published } = runTests([adds, lost, stopped])

        const [report] = yield* ran

        expect(report).toStrictEqual(unitReport)
        expect(published.slice(3)).toStrictEqual([
          TestAttempted.make({ run: 'unit · mac', attempt: adds }),
          lost,
          RunFinished.make({ report }),
        ])
      }),
  )

  it.effect.each([
    {
      outputs: [adds],
      defect: 'the test runner ended without saying how it stopped',
    },
    {
      outputs: [stopped, adds],
      defect: 'the test runner went on after it stopped: TestAttempt',
    },
  ])('dies when $defect', ({ outputs, defect }) =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(runTests(outputs).ran)

      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect)
    }),
  )

  it.effect(
    'hands the runner each chosen run on each of its devices, where the configuration puts it',
    () =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([stopped], {
          config: {
            macs: { mac: {}, studio: {} },
            runs: [
              {
                name: 'core',
                package: 'Packages/Core',
                scheme: 'Core',
                devices: ['mac', 'studio'],
                retry: 2,
                xcodebuildArgs: ['-skipMacroValidation'],
                testEnvironment: { CORE_SEED: '1' },
              },
              { name: 'app', project: 'App/App.xcodeproj', scheme: 'App', devices: ['mac'] },
              {
                name: 'all',
                workspace: '../Shared/All.xcworkspace',
                scheme: 'All',
                devices: ['studio'],
              },
            ],
          },
          request: RunTestsRequest.make({
            start: '/work/App',
            runs: ['core', 'app', 'all'],
            devices: [],
            physical: false,
            bail: 0,
            retry: null,
            repeat: null,
            iterations: null,
            lastFailed: false,
            coverage: false,
            passWithNoTests: true,
            updateSnapshots: false,
            filters: [],
            xcodebuildArgs: [],
          }),
        })

        expect(yield* ran).toHaveLength(4)
        expect(handed.toSorted(byName)).toStrictEqual(
          [
            RunnerRequest.make({
              ...unitOnMac,
              name: 'core · mac',
              folder: 'core-mac',
              directory: '/work/Packages/Core',
              scheme: 'Core',
              passesWithNoTests: true,
              xcodebuildArgs: ['-skipMacroValidation'],
              testEnvironment: { CORE_SEED: '1' },
              rerun: { _tag: 'RetryOnFailure', retries: 2 },
            }),
            RunnerRequest.make({
              ...unitOnMac,
              name: 'core · studio',
              folder: 'core-studio',
              directory: '/work/Packages/Core',
              scheme: 'Core',
              passesWithNoTests: true,
              xcodebuildArgs: ['-skipMacroValidation'],
              testEnvironment: { CORE_SEED: '1' },
              rerun: { _tag: 'RetryOnFailure', retries: 2 },
            }),
            RunnerRequest.make({
              ...unitOnMac,
              name: 'app · mac',
              folder: 'app-mac',
              container: { _tag: 'Project', path: '/work/App/App.xcodeproj' },
              scheme: 'App',
              passesWithNoTests: true,
            }),
            RunnerRequest.make({
              ...unitOnMac,
              name: 'all · studio',
              folder: 'all-studio',
              container: { _tag: 'Workspace', path: '/Shared/All.xcworkspace' },
              scheme: 'All',
              passesWithNoTests: true,
            }),
          ].toSorted(byName),
        )
      }),
  )

  it.effect.each([
    { coverage: { enabled: true }, flag: false, measured: ['Sample'] },
    {
      coverage: { enabled: true, targets: ['SampleTests'] },
      flag: false,
      measured: ['SampleTests'],
    },
    { coverage: {}, flag: true, measured: ['Sample'] },
  ])(
    'measures the line coverage of the code targets, or of the ones coverage.targets names: $measured with $coverage and --coverage $flag',
    ({ coverage, flag, measured }) =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([], {
          config: {
            macs: { mac: {} },
            runs: [{ name: 'unit', scheme: 'Sample', devices: ['mac'], coverage }],
          },
          request: RunTestsRequest.make({ ...choice(), coverage: flag }),
          runner: () =>
            Stream.make(
              RunnerStopped.make({
                ...stopped,
                coverage: [
                  TargetCoverage.make({
                    name: 'SampleTests',
                    coveredLines: 23,
                    executableLines: 35,
                  }),
                  TargetCoverage.make({ name: 'Sample', coveredLines: 1, executableLines: 1 }),
                ],
              }),
            ),
        })

        const [report] = yield* ran

        expect([
          handed.map(request => request.coverage),
          report?.coverage?.targets.map(target => target.name),
        ]).toStrictEqual([[true], measured])
      }),
  )

  it.effect.each([
    { filters: [], lastFailed: false, checked: true },
    { filters: ['Arithmetic'], lastFailed: false, checked: false },
    { filters: [], lastFailed: true, checked: false },
  ])(
    'checks coverage.lines only when every chosen test ran: checked $checked with filters $filters and --last-failed $lastFailed',
    ({ filters, lastFailed, checked }) =>
      Effect.gen(function* () {
        const { ran } = runTests([], {
          config: {
            macs: { mac: {} },
            runs: [
              {
                name: 'unit',
                scheme: 'Sample',
                devices: ['mac'],
                coverage: { enabled: true, lines: 90 },
              },
            ],
          },
          request: RunTestsRequest.make({ ...choice(), filters, lastFailed }),
          failedBefore: { 'unit-mac': [subtractsFails.id.toString()] },
          runner: () =>
            Stream.make(
              RunnerStopped.make({
                ...stopped,
                coverage: [
                  TargetCoverage.make({ name: 'Sample', coveredLines: 1, executableLines: 1 }),
                ],
              }),
            ),
        })

        const [report] = yield* ran

        expect(report?.coverage?.threshold).toStrictEqual({ lines: 90, checked })
      }),
  )

  it.effect('measures no line coverage when neither the run nor --coverage asks for it', () =>
    Effect.gen(function* () {
      const { ran, handed } = runTests([stopped])

      const [report] = yield* ran

      expect([handed.map(request => request.coverage), report?.coverage]).toStrictEqual([
        [false],
        null,
      ])
    }),
  )

  it.effect('tests on a physical device by its UDID', () =>
    Effect.gen(function* () {
      const { ran, handed } = runTests([stopped], {
        config: {
          physicalDevices: { tv: { platform: 'tvOS', udid: '00008110-0001' } },
          runs: [{ name: 'ui', scheme: 'App', devices: ['tv'] }],
        },
        request: RunTestsRequest.make({ ...choice(), physical: true }),
      })

      yield* ran

      expect(handed.map(({ destinations }) => destinations)).toStrictEqual([
        [Destination.make({ argument: 'id=00008110-0001', label: 'physical tvOS device' })],
      ])
    }),
  )

  it.effect(
    'reserves a simulator once for its device, and copies of it for a run with workers, never one twice',
    () =>
      Effect.gen(function* () {
        const { ran, handed, reserved } = runTests([stopped], {
          config: {
            simulators: { phone: { platform: 'iOS', model: 'iPhone 18 Pro' } },
            runs: [
              { name: 'unit', scheme: 'App', devices: ['phone'] },
              { name: 'ui', scheme: 'App', devices: ['phone'], workers: 3 },
              { name: 'smoke', scheme: 'App', devices: ['phone'] },
            ],
          },
        })

        yield* ran

        expect([
          reserved,
          handed.map(({ destinations }) => destinations.map(({ argument }) => argument)),
        ]).toStrictEqual([
          [
            { device: 'phone', taken: [] },
            { device: 'phone', taken: ['phone-1'] },
            { device: 'phone', taken: ['phone-1', 'phone-2'] },
          ],
          [['id=phone-1'], ['id=phone-1', 'id=phone-2', 'id=phone-3'], ['id=phone-1']],
        ])
      }),
  )

  it.effect('tells which simulator each worker of a device tests on, once per simulator', () =>
    Effect.gen(function* () {
      const { ran, published } = runTests([stopped], {
        config: {
          simulators: { phone: { platform: 'iOS', model: 'iPhone 18 Pro' } },
          runs: [
            { name: 'unit', scheme: 'App', devices: ['phone'] },
            { name: 'ui', scheme: 'App', devices: ['phone'], workers: 2 },
          ],
        },
      })

      yield* ran

      expect(published.filter(event => event._tag === 'SimulatorReserved')).toStrictEqual([
        SimulatorReserved.make({ device: 'phone', simulator: 'iPhone 18 Pro', worker: 1 }),
        SimulatorReserved.make({ device: 'phone', simulator: 'iPhone 18 Pro 2', worker: 2 }),
      ])
    }),
  )

  it.effect(
    'tells when a device tests on a copy of its simulator, which another xct or a person uses',
    () =>
      Effect.gen(function* () {
        const { ran, published } = runTests([stopped], {
          config: {
            simulators: { phone: { platform: 'iOS', model: 'iPhone 18 Pro' } },
            runs: [{ name: 'ui', scheme: 'App', devices: ['phone'], workers: 2 }],
          },
          inUse: ['iPhone 18 Pro'],
        })

        yield* ran

        expect(published.filter(event => event._tag === 'SimulatorCopyTaken')).toStrictEqual([
          SimulatorCopyTaken.make({
            device: 'phone',
            simulator: 'iPhone 18 Pro',
            copy: 'iPhone 18 Pro 2',
          }),
        ])
      }),
  )

  it.effect(
    'tests the devices at once and the runs of a device one after another, and reports in the order of the configuration',
    () =>
      Effect.gen(function* () {
        const steps: Array<string> = []
        const { ran } = runTests([], {
          config: {
            macs: { mac: {}, studio: {} },
            runs: [
              { name: 'unit', scheme: 'App', devices: ['mac', 'studio'] },
              { name: 'ui', scheme: 'App', devices: ['mac'] },
            ],
          },
          runner: ({ name }) =>
            Stream.fromEffect(
              Effect.gen(function* () {
                steps.push(`start ${name}`)
                yield* Effect.yieldNow
                steps.push(`end ${name}`)
                return stopped
              }),
            ),
        })

        const reports = yield* ran

        expect([
          steps.slice(0, 2),
          steps.filter(step => step.endsWith('· mac')),
          reports.map(({ name }) => name),
        ]).toStrictEqual([
          ['start unit · mac', 'start unit · studio'],
          ['start unit · mac', 'end unit · mac', 'start ui · mac', 'end ui · mac'],
          ['unit · mac', 'unit · studio', 'ui · mac'],
        ])
      }),
  )

  it.effect(
    'hands the runner the filters, the arguments of the command line after those of the run, the snapshot update and the slow-test threshold',
    () =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([stopped], {
          config: {
            macs: { mac: {} },
            runs: [
              {
                name: 'unit',
                scheme: 'Sample',
                devices: ['mac'],
                xcodebuildArgs: ['-skipMacroValidation'],
                slowTestThreshold: 1000,
              },
            ],
          },
          request: RunTestsRequest.make({
            ...choice(),
            filters: ['ArithmeticTests/'],
            xcodebuildArgs: ['-quiet'],
            updateSnapshots: true,
          }),
        })

        const [report] = yield* ran

        expect([handed, report?.slowTestThreshold]).toStrictEqual([
          [
            RunnerRequest.make({
              ...unitOnMac,
              filters: ['ArithmeticTests/'],
              xcodebuildArgs: ['-skipMacroValidation', '-quiet'],
              updateSnapshots: true,
            }),
          ],
          Duration.millis(1000),
        ])
      }),
  )

  it.effect('asks for the schemes only of a run that names none', () =>
    Effect.gen(function* () {
      const { ran, listed } = runTests([stopped], { schemes: ['Other'] })

      yield* ran

      expect(listed).toStrictEqual([])
    }),
  )

  it.effect.each([
    { found: ['App'], scheme: 'App' },
    { found: ['Core', 'Core-Package', 'Utilities'], scheme: 'Core-Package' },
  ])(
    'tests a run that names no scheme with $scheme of $found, where it tests',
    ({ found, scheme }) =>
      Effect.gen(function* () {
        const { ran, handed, listed } = runTests([stopped], {
          config: {
            macs: { mac: {} },
            runs: [{ name: 'app', project: 'App/App.xcodeproj', devices: ['mac'] }],
          },
          schemes: found,
        })

        yield* ran

        expect([listed, handed.map(runnerRequest => runnerRequest.scheme)]).toStrictEqual([
          [{ directory: '/work', container: { _tag: 'Project', path: '/work/App/App.xcodeproj' } }],
          [scheme],
        ])
      }),
  )

  it.effect.each([
    { found: [], refusal: new NoScheme({ run: 'core', directory: '/work/Packages/Core' }) },
    {
      found: ['Core', 'Utilities'],
      refusal: new SeveralSchemes({ run: 'core', schemes: ['Core', 'Utilities'] }),
    },
    {
      found: ['Core-Package', 'Utilities-Package'],
      refusal: new SeveralSchemes({ run: 'core', schemes: ['Core-Package', 'Utilities-Package'] }),
    },
  ])(
    'refuses a run that names no scheme when $found leaves no one scheme, before anything runs',
    ({ found, refusal }) =>
      Effect.gen(function* () {
        const { ran, handed } = runTests([stopped], {
          config: {
            macs: { mac: {} },
            runs: [...ONE_RUN.runs, { name: 'core', package: 'Packages/Core', devices: ['mac'] }],
          },
          schemes: found,
        })

        expect([yield* Effect.flip(ran), handed]).toStrictEqual([refusal, []])
      }),
  )
})
