import Run from '@xct/domain/entities/Run'
import RunReport from '@xct/domain/entities/RunReport'
import SimulatorCopyTaken from '@xct/domain/events/SimulatorCopyTaken'
import SimulatorReserved from '@xct/domain/events/SimulatorReserved'
import Destination from '@xct/domain/value-objects/Destination'
import LineCoverage from '@xct/domain/value-objects/LineCoverage'
import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Context from 'effect/Context'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Path from 'effect/Path'
import * as Ref from 'effect/Ref'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'
import chooseSteps from '#application/config/chooseSteps'
import type { Device } from '#application/config/chooseSteps'
import NoFailedTestToRun from '#application/errors/NoFailedTestToRun'
import NoScheme from '#application/errors/NoScheme'
import type NothingToTest from '#application/errors/NothingToTest'
import type SchemesUnreadable from '#application/errors/SchemesUnreadable'
import SeveralSchemes from '#application/errors/SeveralSchemes'
import type SimulatorModelMissing from '#application/errors/SimulatorModelMissing'
import type SimulatorRuntimeMissing from '#application/errors/SimulatorRuntimeMissing'
import type UnknownDevice from '#application/errors/UnknownDevice'
import type UnknownRun from '#application/errors/UnknownRun'
import type XctConfigInvalid from '#application/errors/XctConfigInvalid'
import type XctConfigNotFound from '#application/errors/XctConfigNotFound'
import type XctConfigUnreadable from '#application/errors/XctConfigUnreadable'
import LastFailedTests from '#application/ports/LastFailedTests'
import SchemeCatalog from '#application/ports/SchemeCatalog'
import SimulatorPool from '#application/ports/SimulatorPool'
import TestRunner from '#application/ports/TestRunner'
import XctConfigSource from '#application/ports/XctConfigSource'
import RunnerRequest from '#application/requests/RunnerRequest'
import type RunTestsRequest from '#application/requests/RunTestsRequest'
import RunEvents from '#application/services/RunEvents'

/**
 * Tests what the configuration names, as the request chooses it. Each device is a lane: the devices test at once, the
 * runs of a device one after another, each telling its attempts as they finish and ending in its report; the reports
 * come in the order of the configuration. A simulator is reserved for its lane until the caller's scope closes, so runs
 * again in that scope find it booted; a run with workers takes copies of it. What cannot run is refused before anything runs: a missing scheme, a missing simulator runtime or
 * model.
 */
export default class RunTestsUseCase extends Context.Service<
  RunTestsUseCase,
  {
    readonly execute: (
      request: RunTestsRequest,
      stop: Effect.Effect<void>,
    ) => Effect.Effect<
      ReadonlyArray<RunReport>,
      | XctConfigNotFound
      | XctConfigUnreadable
      | XctConfigInvalid
      | UnknownRun
      | UnknownDevice
      | NothingToTest
      | NoFailedTestToRun
      | SchemesUnreadable
      | NoScheme
      | SeveralSchemes
      | SimulatorRuntimeMissing
      | SimulatorModelMissing,
      Scope.Scope
    >
  }
>()('@xct/application/usecases/RunTestsUseCase') {
  static readonly layer = Layer.effect(
    RunTestsUseCase,
    Effect.gen(function* () {
      const configSource = yield* XctConfigSource
      const runner = yield* TestRunner
      const events = yield* RunEvents
      const path = yield* Path.Path
      const schemeCatalog = yield* SchemeCatalog
      const simulators = yield* SimulatorPool
      const lastFailedTests = yield* LastFailedTests

      const runOne = Effect.fn('RunTestsUseCase.runOne')(function* (
        request: RunnerRequest,
        slowTestThreshold: Duration.Duration,
        coverage: {
          readonly targets: ReadonlyArray<string> | undefined
          readonly threshold: LineCoverage['threshold']
        },
        stop: Effect.Effect<'cancelled' | 'interrupted'>,
        bail: {
          readonly after: number
          readonly failed: Ref.Ref<number>
          readonly done: Deferred.Deferred<void>
        } | null,
      ) {
        const retries = request.rerun?._tag === 'RetryOnFailure' ? request.rerun.retries : 0
        const failuresToFail = retries + 1
        const failures = new Map<string, number>()
        const started = Run.make({
          name: request.name,
          scheme: request.scheme,
          destination: request.destinations[0].label,
          slowTestThreshold,
          passesWithNoTests: request.passesWithNoTests,
          retries,
          iteration: request.iteration,
          attempts: [],
        })
        if (bail !== null && (yield* Deferred.isDone(bail.done))) {
          const { report, events: recorded } = started.finish({
            ending: 'cancelled',
            buildDuration: Duration.zero,
            testDuration: Duration.zero,
            tests: [],
            errors: [],
            snapshots: [],
            coverage: null,
            log: null,
          })
          yield* events.publishAll(recorded)
          return report
        }
        const ended = yield* Stream.runFoldEffect(
          runner.run(request, stop),
          (): Run | RunReport => started,
          (state, output) =>
            state instanceof RunReport
              ? Effect.die(`the test runner went on after it stopped: ${output._tag}`)
              : Match.valueTags(output, {
                  TestAttempt: attempt => {
                    const { run, events: recorded } = state.recordAttempt(attempt)
                    const test = attempt.id.toString()
                    const failedTimes =
                      attempt.status === 'failed' ? (failures.get(test) ?? 0) + 1 : null
                    if (failedTimes !== null) {
                      failures.set(test, failedTimes)
                    }
                    return events.publishAll(recorded).pipe(
                      Effect.andThen(
                        bail !== null && failedTimes === failuresToFail
                          ? Effect.flatMap(
                              Ref.updateAndGet(bail.failed, failed => failed + 1),
                              failed =>
                                failed >= bail.after
                                  ? Deferred.succeed(bail.done, undefined)
                                  : Effect.void,
                            )
                          : Effect.void,
                      ),
                      Effect.as(run),
                    )
                  },
                  LiveProgressLost: lost => Effect.as(events.publishAll([lost]), state),
                  RunnerStopped: ({
                    ending,
                    buildDuration,
                    testDuration,
                    tests,
                    errors,
                    snapshots,
                    coverage: measured,
                    log,
                  }) => {
                    const testTargets = new Set(tests.map(test => test.id.target))
                    const { report, events: recorded } = state.finish({
                      ending,
                      buildDuration,
                      testDuration,
                      tests,
                      errors,
                      snapshots,
                      coverage:
                        measured === null
                          ? null
                          : LineCoverage.make({
                              targets: measured
                                .filter(target =>
                                  coverage.targets === undefined
                                    ? !testTargets.has(target.name)
                                    : coverage.targets.includes(target.name),
                                )
                                .toSorted((a, b) => a.name.localeCompare(b.name)),
                              threshold: coverage.threshold,
                            }),
                      log,
                    })
                    return Effect.as(events.publishAll(recorded), report)
                  },
                }),
        )

        return ended instanceof RunReport
          ? ended
          : yield* Effect.die('the test runner ended without saying how it stopped')
      })

      /** The next destination of a device: a Mac and a physical device have one, a simulator gives a copy each time. */
      const reserveDestination = Effect.fn('RunTestsUseCase.reserveDestination')(function* (
        device: Device,
        taken: Array<string>,
      ) {
        if (device.kind === 'mac') {
          return Destination.make({ argument: 'platform=macOS', label: 'macOS' })
        }
        if (device.kind === 'physical') {
          return Destination.make({
            argument: `id=${device.udid}`,
            label: `physical ${device.platform} device`,
          })
        }
        const reserved = yield* simulators.reserve(device, taken)
        yield* events.publishAll([
          ...(reserved.copyOf !== null && taken.length === 0
            ? [
                SimulatorCopyTaken.make({
                  device: device.name,
                  simulator: reserved.copyOf,
                  copy: reserved.name,
                }),
              ]
            : []),
          SimulatorReserved.make({
            device: device.name,
            simulator: reserved.name,
            worker: taken.length + 1,
          }),
        ])
        taken.push(reserved.udid)
        return reserved.destination
      })

      return RunTestsUseCase.of({
        execute: Effect.fn('RunTestsUseCase.execute')(function* (
          request: RunTestsRequest,
          stop: Effect.Effect<void>,
        ) {
          const { directory, config } = yield* configSource.find(request.start)
          const chosen = yield* Effect.forEach(
            yield* chooseSteps(config, request),
            ({ run, device }) =>
              Effect.gen(function* () {
                const folder = `${run.name}-${device.name}`
                if (!request.lastFailed) {
                  return {
                    run,
                    device,
                    folder,
                    filters: request.filters,
                    passesWithNoTests: request.passWithNoTests,
                  }
                }
                const failed = yield* lastFailedTests.read(directory, folder)
                return {
                  run,
                  device,
                  folder,
                  filters:
                    request.filters.length === 0
                      ? failed
                      : failed.filter(test =>
                          request.filters.some(filter => test.includes(filter)),
                        ),
                  passesWithNoTests: true,
                }
              }),
          )
          const steps = request.lastFailed ? chosen.filter(step => step.filters.length > 0) : chosen
          if (steps.length === 0) {
            return yield* new NoFailedTestToRun()
          }
          const planned = yield* Effect.forEach(
            steps,
            ({ run, device, folder, filters, passesWithNoTests }, index) =>
              Effect.gen(function* () {
                const runDirectory =
                  run.package === undefined ? directory : path.resolve(directory, run.package)
                const container: XcodeContainer | null =
                  run.project === undefined
                    ? run.workspace === undefined
                      ? null
                      : { _tag: 'Workspace', path: path.resolve(directory, run.workspace) }
                    : { _tag: 'Project', path: path.resolve(directory, run.project) }
                const schemes =
                  run.scheme === undefined ? yield* schemeCatalog.list(runDirectory, container) : []
                const packageSchemes = schemes.filter(scheme => scheme.endsWith('-Package'))
                const scheme =
                  run.scheme
                  ?? (schemes.length === 1
                    ? schemes[0]
                    : packageSchemes.length === 1
                      ? packageSchemes[0]
                      : undefined)

                return scheme === undefined
                  ? yield* schemes.length === 0
                      ? new NoScheme({ run: run.name, directory: runDirectory })
                      : new SeveralSchemes({ run: run.name, schemes })
                  : {
                      index,
                      run,
                      device,
                      folder,
                      filters,
                      passesWithNoTests,
                      scheme,
                      runDirectory,
                      container,
                    }
              }),
            { concurrency: 1 },
          )
          const lanes = [...Map.groupBy(planned, step => step.device.name).values()]
          const bail =
            request.bail === 0
              ? null
              : {
                  after: request.bail,
                  failed: yield* Ref.make(0),
                  done: yield* Deferred.make<void>(),
                }
          const stopping = Effect.raceFirst(
            Effect.as(stop, 'interrupted' as const),
            bail === null
              ? Effect.never
              : Effect.as(Deferred.await(bail.done), 'cancelled' as const),
          )

          const reserved = yield* Effect.forEach(
            lanes,
            lane =>
              Effect.gen(function* () {
                const taken: Array<string> = []
                const [first] = lane
                const own = yield* reserveDestination(first.device, taken)
                return { lane, taken, destinations: [own] }
              }),
            { concurrency: 1 },
          )
          const runPass = (iteration: number | null) =>
            Effect.forEach(
              reserved,
              ({ lane, taken, destinations }) =>
                Effect.forEach(
                  lane,
                  ({
                    index,
                    run,
                    device,
                    folder,
                    filters,
                    passesWithNoTests,
                    scheme,
                    runDirectory,
                    container,
                  }) =>
                    Effect.gen(function* () {
                      const needed =
                        device.kind === 'simulator'
                        && !(bail !== null && (yield* Deferred.isDone(bail.done)))
                          ? run.workers
                          : 1
                      while (destinations.length < needed) {
                        destinations.push(yield* reserveDestination(device, taken))
                      }
                      const [own, ...workers] = destinations
                      const retries = request.retry ?? run.retry
                      const rerun =
                        request.repeat === null
                          ? retries > 0
                            ? ({ _tag: 'RetryOnFailure', retries } as const)
                            : null
                          : ({ _tag: 'RepeatUntilFailure', runs: request.repeat } as const)
                      const report = yield* runOne(
                        RunnerRequest.make({
                          name: `${run.name} · ${device.name}${iteration === null ? '' : ` · iteration ${iteration}`}`,
                          root: directory,
                          folder,
                          directory: runDirectory,
                          container,
                          scheme,
                          destinations: [own, ...workers.slice(0, needed - 1)],
                          filters,
                          passesWithNoTests,
                          updateSnapshots: request.updateSnapshots,
                          iteration,
                          coverage: request.coverage || run.coverage.enabled,
                          xcodebuildArgs: [...run.xcodebuildArgs, ...request.xcodebuildArgs],
                          testEnvironment: run.testEnvironment,
                          rerun,
                        }),
                        Duration.millis(run.slowTestThreshold),
                        {
                          targets: run.coverage.targets,
                          threshold:
                            run.coverage.lines === undefined
                              ? null
                              : {
                                  lines: run.coverage.lines,
                                  checked: request.filters.length === 0 && !request.lastFailed,
                                },
                        },
                        stopping,
                        bail,
                      )
                      const earlier = yield* lastFailedTests.read(directory, folder)
                      const ended = new Set(
                        report.tests
                          .filter(test => test.status !== 'skipped')
                          .map(test => test.id.toString()),
                      )
                      yield* lastFailedTests.write(directory, folder, [
                        ...earlier.filter(test => !ended.has(test)),
                        ...report.tests
                          .filter(test => test.status === 'failed')
                          .map(test => test.id.toString()),
                      ])
                      return { index, report }
                    }),
                  { concurrency: 1 },
                ),
              { concurrency: 'unbounded' },
            ).pipe(
              Effect.map(lanesRan =>
                lanesRan
                  .flat()
                  .toSorted((a, b) => a.index - b.index)
                  .map(({ report }) => report),
              ),
            )

          const reports: Array<RunReport> = []
          for (const iteration of request.iterations === null
            ? [null]
            : Array.from({ length: request.iterations }, (_, pass) => pass + 1)) {
            const pass = yield* runPass(iteration)
            reports.push(...pass)
            if (
              pass.some(report => report.ending === 'interrupted')
              || (bail !== null && (yield* Deferred.isDone(bail.done)))
            ) {
              break
            }
          }
          return reports
        }),
      })
    }),
  )
}
