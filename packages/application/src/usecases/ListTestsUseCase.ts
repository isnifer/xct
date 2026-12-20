import Run from '@xct/domain/entities/Run'
import type Destination from '@xct/domain/value-objects/Destination'
import * as Context from 'effect/Context'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import type * as Path from 'effect/Path'
import type * as Scope from 'effect/Scope'
import chooseSteps from '#application/config/chooseSteps'
import locateRun from '#application/config/locateRun'
import type ArtifactNotWritten from '#application/errors/ArtifactNotWritten'
import type NoScheme from '#application/errors/NoScheme'
import type NothingToTest from '#application/errors/NothingToTest'
import type SchemesUnreadable from '#application/errors/SchemesUnreadable'
import type SeveralSchemes from '#application/errors/SeveralSchemes'
import type SimulatorModelMissing from '#application/errors/SimulatorModelMissing'
import type SimulatorRuntimeMissing from '#application/errors/SimulatorRuntimeMissing'
import type UnknownDevice from '#application/errors/UnknownDevice'
import type UnknownRun from '#application/errors/UnknownRun'
import type XctConfigInvalid from '#application/errors/XctConfigInvalid'
import type XctConfigNotFound from '#application/errors/XctConfigNotFound'
import type XctConfigUnreadable from '#application/errors/XctConfigUnreadable'
import type SchemeCatalog from '#application/ports/SchemeCatalog'
import type SimulatorPool from '#application/ports/SimulatorPool'
import TestRunner from '#application/ports/TestRunner'
import XctConfigSource from '#application/ports/XctConfigSource'
import type ListTestsRequest from '#application/requests/ListTestsRequest'
import RunnerRequest from '#application/requests/RunnerRequest'
import type RunListing from '#application/responses/RunListing'
import reserveDestination from '#application/services/reserveDestination'
import type RunEvents from '#application/services/RunEvents'

/**
 * Lists the tests of each chosen run, built once, on its first chosen device, one run after another in the order of the
 * configuration. A simulator is reserved for its device until the caller's scope closes. What cannot be listed is
 * refused before anything builds: a missing scheme, a missing simulator runtime or model. A log or another file of a run
 * that cannot be written stops the listing.
 */
export default class ListTestsUseCase extends Context.Service<
  ListTestsUseCase,
  {
    readonly execute: (
      request: ListTestsRequest,
    ) => Effect.Effect<
      ReadonlyArray<RunListing>,
      | XctConfigNotFound
      | XctConfigUnreadable
      | XctConfigInvalid
      | UnknownRun
      | UnknownDevice
      | NothingToTest
      | SchemesUnreadable
      | NoScheme
      | SeveralSchemes
      | SimulatorRuntimeMissing
      | SimulatorModelMissing
      | ArtifactNotWritten,
      Scope.Scope
    >
  }
>()('@xct/application/usecases/ListTestsUseCase') {
  static readonly layer = Layer.effect(
    ListTestsUseCase,
    Effect.gen(function* () {
      const configSource = yield* XctConfigSource
      const runner = yield* TestRunner
      const services = yield* Effect.context<
        Path.Path | SchemeCatalog | SimulatorPool | RunEvents
      >()

      return ListTestsUseCase.of({
        execute: Effect.fn('ListTestsUseCase.execute')(function* (request: ListTestsRequest) {
          const { directory, config } = yield* configSource.find(request.start)
          const steps = yield* chooseSteps(config, request)
          const located = yield* Effect.forEach(
            steps.filter(
              (step, index) => steps.findIndex(other => other.run.name === step.run.name) === index,
            ),
            step =>
              Effect.map(
                locateRun(step.run, directory).pipe(Effect.provideContext(services)),
                run => ({
                  ...step,
                  ...run,
                }),
              ),
            { concurrency: 1 },
          )
          const destinations = new Map<string, Destination>()

          return yield* Effect.forEach(
            located,
            ({ run, device, scheme, directory: runDirectory, container }) =>
              Effect.gen(function* () {
                const destination =
                  destinations.get(device.name)
                  ?? (yield* reserveDestination(device, []).pipe(Effect.provideContext(services)))
                destinations.set(device.name, destination)
                const name = `${run.name} · ${device.name}`
                const listed = yield* runner.list(
                  RunnerRequest.make({
                    name,
                    root: directory,
                    folder: `${run.name}-${device.name}-list`,
                    directory: runDirectory,
                    container,
                    scheme,
                    destinations: [destination],
                    filters: request.filters,
                    passesWithNoTests: false,
                    updateSnapshots: false,
                    iteration: null,
                    coverage: false,
                    xcodebuildArgs: [...run.xcodebuildArgs, ...request.xcodebuildArgs],
                    testEnvironment: run.testEnvironment,
                    rerun: null,
                  }),
                )
                if (listed._tag === 'TestsListed' && listed.errors.length === 0) {
                  return { _tag: 'Listed', name, identifiers: listed.identifiers } as const
                }
                const { report } = Run.make({
                  name,
                  scheme,
                  destination: destination.label,
                  slowTestThreshold: Duration.millis(run.slowTestThreshold),
                  passesWithNoTests: false,
                  retries: 0,
                  iteration: null,
                  attempts: [],
                }).finish({
                  ending: listed._tag === 'TestsListed' ? 'tested' : listed.ending,
                  buildDuration: listed.buildDuration,
                  testDuration: Duration.zero,
                  tests: [],
                  errors: listed.errors,
                  snapshots: [],
                  coverage: null,
                  log: listed.log,
                })
                return { _tag: 'NotListed', report } as const
              }),
            { concurrency: 1 },
          )
        }),
      })
    }),
  )
}
