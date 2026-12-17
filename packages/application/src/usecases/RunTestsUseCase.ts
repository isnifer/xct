import Run from '@xct/domain/entities/Run'
import RunReport from '@xct/domain/entities/RunReport'
import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Path from 'effect/Path'
import * as Stream from 'effect/Stream'
import chooseSteps from '#application/config/chooseSteps'
import NoScheme from '#application/errors/NoScheme'
import type NothingToTest from '#application/errors/NothingToTest'
import NotPortedYet from '#application/errors/NotPortedYet'
import type SchemesUnreadable from '#application/errors/SchemesUnreadable'
import SeveralSchemes from '#application/errors/SeveralSchemes'
import type UnknownDevice from '#application/errors/UnknownDevice'
import type UnknownRun from '#application/errors/UnknownRun'
import type XctConfigInvalid from '#application/errors/XctConfigInvalid'
import type XctConfigNotFound from '#application/errors/XctConfigNotFound'
import type XctConfigUnreadable from '#application/errors/XctConfigUnreadable'
import SchemeCatalog from '#application/ports/SchemeCatalog'
import TestRunner from '#application/ports/TestRunner'
import XctConfigSource from '#application/ports/XctConfigSource'
import RunnerRequest from '#application/requests/RunnerRequest'
import type RunTestsRequest from '#application/requests/RunTestsRequest'
import RunEvents from '#application/services/RunEvents'

/**
 * Tests what the configuration names, as the request chooses it: each run on each of its devices, one after another,
 * each telling its attempts as they finish and ending in its report. What the configuration asks for and xct does not
 * do yet is refused before anything runs.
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
      | NotPortedYet
      | SchemesUnreadable
      | NoScheme
      | SeveralSchemes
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

      const runOne = Effect.fn('RunTestsUseCase.runOne')(function* (
        request: RunnerRequest,
        stop: Effect.Effect<void>,
      ) {
        const ended = yield* Stream.runFoldEffect(
          runner.run(request, stop),
          (): Run | RunReport => Run.make({ ...request, attempts: [] }),
          (state, output) =>
            state instanceof RunReport
              ? Effect.die(`the test runner went on after it stopped: ${output._tag}`)
              : Match.valueTags(output, {
                  TestAttempt: attempt => {
                    const { run, events: recorded } = state.recordAttempt(attempt)
                    return Effect.as(events.publishAll(recorded), run)
                  },
                  LiveProgressLost: lost => Effect.as(events.publishAll([lost]), state),
                  RunnerStopped: ({ ending, buildDuration, testDuration, tests, errors }) => {
                    const { report, events: recorded } = state.finish({
                      ending,
                      buildDuration,
                      testDuration,
                      tests,
                      errors,
                    })
                    return Effect.as(events.publishAll(recorded), report)
                  },
                }),
        )

        return ended instanceof RunReport
          ? ended
          : yield* Effect.die('the test runner ended without saying how it stopped')
      })

      return RunTestsUseCase.of({
        execute: Effect.fn('RunTestsUseCase.execute')(function* (
          request: RunTestsRequest,
          stop: Effect.Effect<void>,
        ) {
          const { directory, config } = yield* configSource.find(request.start)
          const steps = yield* chooseSteps(config, request)
          const runnerRequests = yield* Effect.forEach(
            steps,
            ({ run, device }) =>
              Effect.gen(function* () {
                if (device.kind !== 'mac') {
                  return yield* new NotPortedYet({
                    feature:
                      device.kind === 'simulator'
                        ? 'testing on simulators'
                        : 'testing on physical devices',
                  })
                }
                if (run.workers > 1) {
                  return yield* new NotPortedYet({ feature: 'workers' })
                }
                if (run.coverage.enabled) {
                  return yield* new NotPortedYet({ feature: 'coverage' })
                }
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
                  : RunnerRequest.make({
                      name: `${run.name} · ${device.name}`,
                      root: directory,
                      folder: `${run.name}-${device.name}`,
                      directory: runDirectory,
                      container,
                      scheme,
                      destination: 'platform=macOS',
                      passesWithNoTests: request.passWithNoTests,
                      iteration: null,
                      xcodebuildArgs: run.xcodebuildArgs,
                      testEnvironment: run.testEnvironment,
                      rerun: run.retry > 0 ? { _tag: 'RetryOnFailure', retries: run.retry } : null,
                    })
              }),
            { concurrency: 1 },
          )

          return yield* Effect.forEach(
            runnerRequests,
            runnerRequest => runOne(runnerRequest, stop),
            {
              concurrency: 1,
            },
          )
        }),
      })
    }),
  )
}
