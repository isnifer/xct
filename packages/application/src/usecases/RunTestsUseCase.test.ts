import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import LiveProgressLost from '@xct/domain/events/LiveProgressLost'
import type RunEvent from '@xct/domain/events/RunEvent'
import RunFinished from '@xct/domain/events/RunFinished'
import TestAttempted from '@xct/domain/events/TestAttempted'
import Issue from '@xct/domain/value-objects/Issue'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Cause from 'effect/Cause'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import * as Stream from 'effect/Stream'
import decodeXctConfig from '#application/config/decodeXctConfig'
import NoScheme from '#application/errors/NoScheme'
import NotPortedYet from '#application/errors/NotPortedYet'
import SeveralSchemes from '#application/errors/SeveralSchemes'
import SchemeCatalog from '#application/ports/SchemeCatalog'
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
    passWithNoTests: false,
  })
const unitOnMac = RunnerRequest.make({
  name: 'unit · mac',
  root: '/work',
  folder: 'unit-mac',
  directory: '/work',
  container: null,
  scheme: 'Sample',
  destination: 'platform=macOS',
  passesWithNoTests: false,
  iteration: null,
  xcodebuildArgs: [],
  testEnvironment: {},
  rerun: null,
})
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
})

const runTests = (
  outputs: ReadonlyArray<TestAttempt | LiveProgressLost | RunnerStopped>,
  {
    config = ONE_RUN,
    request = choice(),
    schemes = [],
  }: { config?: object; request?: RunTestsRequest; schemes?: ReadonlyArray<string> } = {},
) => {
  const published: Array<RunEvent> = []
  const handed: Array<RunnerRequest> = []
  const listed: Array<{ directory: string; container: XcodeContainer | null }> = []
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
                  directory: '/work',
                  config: decoded,
                })),
            }),
            Layer.mock(TestRunner, {
              run: runnerRequest => {
                handed.push(runnerRequest)
                return Stream.fromIterable(outputs)
              },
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

  return { ran, published, handed, listed }
}

describe(RunTestsUseCase, () => {
  it.effect(
    'tells each attempt as it finishes, then the report of the results the runner gives at its end',
    () =>
      Effect.gen(function* () {
        const { ran, published } = runTests([subtractsFails, adds, subtractsPasses, stopped])

        const [report] = yield* ran

        expect(report).toStrictEqual(RunReport.make({ ...unitOnMac, ...stopped }))
        expect(published).toStrictEqual([
          TestAttempted.make({ attempt: subtractsFails }),
          TestAttempted.make({ attempt: adds }),
          TestAttempted.make({ attempt: subtractsPasses }),
          RunFinished.make({ report }),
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

        expect(report).toStrictEqual(RunReport.make({ ...unitOnMac, ...stopped }))
        expect(published).toStrictEqual([
          TestAttempted.make({ attempt: adds }),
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
    'hands the runner each chosen run on each of its devices, in order, where the configuration puts it',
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
            passWithNoTests: true,
          }),
        })

        expect(yield* ran).toHaveLength(4)
        expect(handed).toStrictEqual([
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
        ])
      }),
  )

  it.effect.each([
    {
      feature: 'testing on simulators',
      config: {
        simulators: { phone: { platform: 'iOS', model: 'iPhone 17' } },
        runs: [{ name: 'ui', scheme: 'App', devices: ['phone'] }],
      },
    },
    {
      feature: 'workers',
      config: {
        macs: { mac: {} },
        runs: [{ name: 'other', scheme: 'Sample', devices: ['mac'], workers: 2 }],
      },
    },
    {
      feature: 'coverage',
      config: {
        macs: { mac: {} },
        runs: [{ name: 'other', scheme: 'Sample', devices: ['mac'], coverage: { enabled: true } }],
      },
    },
  ])('refuses $feature, which it does not do yet, before anything runs', ({ feature, config }) =>
    Effect.gen(function* () {
      const { ran, handed } = runTests([stopped], {
        config: {
          ...config,
          runs: [...ONE_RUN.runs, ...config.runs],
          macs: { mac: {}, ...config.macs },
        },
      })

      expect([yield* Effect.flip(ran), handed]).toStrictEqual([new NotPortedYet({ feature }), []])
    }),
  )

  it.effect('refuses physical devices, which it does not test on yet, before anything runs', () =>
    Effect.gen(function* () {
      const { ran, handed } = runTests([stopped], {
        config: {
          ...ONE_RUN,
          physicalDevices: { tv: { platform: 'tvOS', udid: '1' } },
          runs: [...ONE_RUN.runs, { name: 'tv', scheme: 'App', devices: ['tv'] }],
        },
        request: RunTestsRequest.make({
          start: '/work',
          runs: [],
          devices: [],
          physical: true,
          passWithNoTests: false,
        }),
      })

      expect([yield* Effect.flip(ran), handed]).toStrictEqual([
        new NotPortedYet({ feature: 'testing on physical devices' }),
        [],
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
