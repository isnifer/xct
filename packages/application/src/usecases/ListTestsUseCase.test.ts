import { describe, expect, it } from '@effect/vitest'
import Destination from '@xct/domain/value-objects/Destination'
import Issue from '@xct/domain/value-objects/Issue'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Path from 'effect/Path'
import decodeXctConfig from '#application/config/decodeXctConfig'
import SchemeCatalog from '#application/ports/SchemeCatalog'
import SimulatorPool from '#application/ports/SimulatorPool'
import TestRunner from '#application/ports/TestRunner'
import XctConfigSource from '#application/ports/XctConfigSource'
import ListTestsRequest from '#application/requests/ListTestsRequest'
import type RunnerRequest from '#application/requests/RunnerRequest'
import RunnerStopped from '#application/responses/RunnerStopped'
import TestsListed from '#application/responses/TestsListed'
import RunEvents from '#application/services/RunEvents'
import ListTestsUseCase from './ListTestsUseCase'

const CONFIG = {
  macs: { mac: {} },
  simulators: { iphone: { platform: 'iOS', model: 'iPhone 18 Pro' } },
  runs: [
    { name: 'unit', scheme: 'Sample', devices: ['mac', 'iphone'], xcodebuildArgs: ['-quiet'] },
    { name: 'ui', scheme: 'AppUITests', devices: ['iphone'], testEnvironment: { UI: '1' } },
  ],
}
const choice = (fields: Partial<ListTestsRequest> = {}) =>
  ListTestsRequest.make({
    start: '/work',
    runs: [],
    devices: [],
    physical: false,
    filters: [],
    xcodebuildArgs: [],
    ...fields,
  })
const listed = (identifiers: ReadonlyArray<string>) =>
  TestsListed.make({
    buildDuration: Duration.seconds(3),
    identifiers,
    errors: [],
    log: '/caches/enumerate-tests.log',
  })

const listTests = (
  request: ListTestsRequest,
  runner: (request: RunnerRequest) => TestsListed | RunnerStopped,
) => {
  const handed: Array<RunnerRequest> = []
  const reserved: Array<string> = []
  const ran = Effect.scoped(ListTestsUseCase.use(useCase => useCase.execute(request))).pipe(
    Effect.provide(
      ListTestsUseCase.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.mock(XctConfigSource, {
              find: () =>
                Effect.map(
                  Effect.orDie(decodeXctConfig(CONFIG, '/work/xct.config.ts')),
                  config => ({ file: '/work/xct.config.ts', directory: '/work', config }),
                ),
            }),
            Layer.mock(SchemeCatalog, { list: () => Effect.succeed([]) }),
            Layer.mock(TestRunner, {
              list: runnerRequest =>
                Effect.sync(() => {
                  handed.push(runnerRequest)
                  return runner(runnerRequest)
                }),
            }),
            Layer.mock(SimulatorPool, {
              reserve: device =>
                Effect.sync(() => {
                  reserved.push(device.name)
                  return {
                    udid: device.name,
                    name: device.model,
                    destination: Destination.make({
                      argument: `id=${device.name}`,
                      label: `${device.model} · iOS 27.3`,
                    }),
                    copyOf: null,
                  }
                }),
            }),
            Layer.mock(RunEvents, { publishAll: () => Effect.void }),
            Path.layer,
          ),
        ),
      ),
    ),
  )

  return { ran, handed, reserved }
}

describe(ListTestsUseCase, () => {
  it.effect(
    'lists each run once, on its first chosen device, with the filters and xcodebuild arguments of the request',
    () =>
      Effect.gen(function* () {
        const { ran, handed, reserved } = listTests(
          choice({ filters: ['Arithmetic'], xcodebuildArgs: ['-verbose'] }),
          request =>
            listed(
              request.name === 'unit · mac'
                ? ['SampleTests/ArithmeticTests/testAdds()']
                : ['AppUITests/LaunchTests/testArithmeticScreen()'],
            ),
        )

        expect([
          yield* ran,
          handed.map(request => [
            request.name,
            request.folder,
            request.destinations.map(destination => destination.argument),
            request.filters,
            request.xcodebuildArgs,
            request.testEnvironment,
          ]),
          reserved,
        ]).toStrictEqual([
          [
            {
              _tag: 'Listed',
              name: 'unit · mac',
              identifiers: ['SampleTests/ArithmeticTests/testAdds()'],
            },
            {
              _tag: 'Listed',
              name: 'ui · iphone',
              identifiers: ['AppUITests/LaunchTests/testArithmeticScreen()'],
            },
          ],
          [
            [
              'unit · mac',
              'unit-mac-list',
              ['platform=macOS'],
              ['Arithmetic'],
              ['-quiet', '-verbose'],
              {},
            ],
            [
              'ui · iphone',
              'ui-iphone-list',
              ['id=iphone'],
              ['Arithmetic'],
              ['-verbose'],
              { UI: '1' },
            ],
          ],
          ['iphone'],
        ])
      }),
  )

  it.effect('reserves a simulator once for the runs that list on it', () =>
    Effect.gen(function* () {
      const { ran, reserved } = listTests(choice({ devices: ['iphone'] }), () => listed([]))
      yield* ran

      expect(reserved).toStrictEqual(['iphone'])
    }),
  )

  it.effect(
    'reports a run whose build failed, or whose tests could not be listed, as a run that did not pass',
    () =>
      Effect.gen(function* () {
        const crashed = Issue.make({
          message: 'The test runner exited with code 9',
          location: null,
        })
        const { ran } = listTests(choice(), request =>
          request.name === 'unit · mac'
            ? RunnerStopped.make({
                ending: 'buildFailed',
                buildDuration: Duration.seconds(2),
                testDuration: Duration.zero,
                tests: [],
                errors: [Issue.make({ message: 'cannot find type Foo in scope', location: null })],
                snapshots: [],
                coverage: null,
                log: '/caches/build.log',
              })
            : TestsListed.make({ ...listed([]), errors: [crashed] }),
        )
        const listings = yield* ran

        expect(
          listings.map(listing =>
            listing._tag === 'NotListed'
              ? [
                  listing.report.name,
                  listing.report.outcome,
                  listing.report.errors.map(error => error.message),
                ]
              : listing,
          ),
        ).toStrictEqual([
          ['unit · mac', 'buildFailed', ['cannot find type Foo in scope']],
          ['ui · iphone', 'failed', ['The test runner exited with code 9']],
        ])
      }),
  )
})
