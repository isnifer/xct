#!/usr/bin/env bun
import { homedir } from 'node:os'
import { styleText } from 'node:util'
import * as BunServices from '@effect/platform-bun/BunServices'
import defineConfig from '@xct/application/config/defineConfig'
import RunTestsRequest from '@xct/application/requests/RunTestsRequest'
import RunEvents from '@xct/application/services/RunEvents'
import RunTestsUseCase from '@xct/application/usecases/RunTestsUseCase'
import type RunReport from '@xct/domain/entities/RunReport'
import RunOutcomeSeverity from '@xct/domain/value-objects/RunOutcomeSeverity'
import XctConfigFile from '@xct/infrastructure/config/XctConfigFile'
import ProcessLocks from '@xct/infrastructure/locks/ProcessLocks'
import SimctlSimulatorPool from '@xct/infrastructure/simulators/SimctlSimulatorPool'
import XcodebuildArtifacts from '@xct/infrastructure/xcodebuild/XcodebuildArtifacts'
import XcodebuildSchemeCatalog from '@xct/infrastructure/xcodebuild/XcodebuildSchemeCatalog'
import XcodebuildTestRunner from '@xct/infrastructure/xcodebuild/XcodebuildTestRunner'
import { Argument, Command, Flag } from 'effect/cli'
import * as Clock from 'effect/Clock'
import * as Console from 'effect/Console'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Order from 'effect/Order'
import * as Path from 'effect/Path'
import * as Queue from 'effect/Queue'
import * as Runtime from 'effect/Runtime'
import * as Stream from 'effect/Stream'
import RunRefused from '#cli/errors/RunRefused'
import RunsNotPassed from '#cli/errors/RunsNotPassed'
import formatAttempt from '#cli/report/formatAttempt'
import formatRunReport from '#cli/report/formatRunReport'
import formatRunsSummary from '#cli/report/formatRunsSummary'
import formatSuites from '#cli/report/formatSuites'
import trackProgress from '#cli/report/trackProgress'
import isIgnoredPath from '#cli/watch/isIgnoredPath'
import packageJson from '../package.json' with { type: 'json' }

const XCT_CACHES = `${homedir()}/Library/Caches/xct`
const PROGRESS_QUIET_TIME = Duration.seconds(15)
const CTRL_C = '\u0003'
const CLEAR_SCREEN = '\u001B[2J\u001B[H'
const stopRequested = Promise.withResolvers<void>()
const commandLine = process.argv.slice(2)
const endOfOptions = commandLine.indexOf('--')
const xcodebuildArgs = endOfOptions === -1 ? [] : commandLine.slice(endOfOptions + 1)

const selection = {
  filters: Argument.String('filter').pipe(
    Argument.withDescription(
      'Only the tests whose Target/Suite/test() contains it; repeat for several. Arguments after -- go to xcodebuild.',
    ),
    Argument.atLeast(0),
  ),
  runs: Flag.String('run').pipe(
    Flag.withDescription('Only this run of the configuration; repeat for several.'),
    Flag.atLeast(0),
  ),
  devices: Flag.String('device').pipe(
    Flag.withDescription(
      'Only on this device of the configuration, physical ones included; repeat for several.',
    ),
    Flag.atLeast(0),
  ),
  physical: Flag.Boolean('physical').pipe(
    Flag.withDescription(
      'Also on the physical devices of the chosen runs. Without it, and without --device, xct tests on this Mac and simulators only.',
    ),
    Flag.withDefault(false),
  ),
  reporter: Flag.Literals('reporter', ['default', 'verbose']).pipe(
    Flag.withDescription(
      'default: a line per suite as each run ends; verbose: a line per test as it finishes.',
    ),
    Flag.withDefault('default'),
  ),
  passWithNoTests: Flag.Boolean('pass-with-no-tests').pipe(
    Flag.withDescription('Exit with 0 when no test matches.'),
    Flag.withDefault(false),
  ),
}

const runAndReport = Effect.fn('runAndReport')(function* (
  request: RunTestsRequest,
  reporter: 'default' | 'verbose',
) {
  const session = yield* Effect.gen(function* () {
    const events = yield* RunEvents
    const useCase = yield* RunTestsUseCase
    const progress = trackProgress(PROGRESS_QUIET_TIME)
    const printer = yield* events.subscribe.pipe(
      Stream.runForEach(event =>
        Match.valueTags(event, {
          TestAttempted: ({ run, attempt }) =>
            reporter === 'verbose'
              ? Console.log(formatAttempt(run, attempt))
              : Effect.flatMap(Clock.currentTimeMillis, now => {
                  const line = progress(run, attempt, now)
                  return line === null ? Effect.void : Console.log(line)
                }),
          SimulatorCopyTaken: ({ device, simulator, copy }) =>
            Console.error(
              `xct: ${simulator} is in use (another xct holds it, or something booted it outside xct): ${device} tests on its copy ${copy}, which has only the settings of xct.config.ts, not ones changed by hand`,
            ),
          LiveProgressLost: ({ reason }) =>
            Console.error(`xct: the tests are reported when the run ends: ${reason}`),
          RunFinished: ({ report }) =>
            Console.log(
              [
                ...(reporter === 'default' && report.tests.length > 0
                  ? [formatSuites(report)]
                  : []),
                formatRunReport(report, request.start),
              ].join('\n'),
            ),
        }),
      ),
      Effect.forkDetach({ startImmediately: true }),
    )
    const ran = yield* Effect.exit(
      Effect.timed(
        useCase.execute(
          request,
          Effect.promise(() => stopRequested.promise),
        ),
      ),
    )
    return { printer, ran }
  }).pipe(Effect.provide(RunTestsUseCase.layer.pipe(Layer.provideMerge(RunEvents.layer))))
  yield* Fiber.join(session.printer)

  const [took, reports] = yield* session.ran.pipe(
    Effect.catchTags({
      XctConfigNotFound: ({ start }) =>
        new RunRefused({
          reason: `no xct.config.ts in ${start} or above; it names the devices and runs`,
        }),
      XctConfigUnreadable: ({ file, reason }) =>
        new RunRefused({ reason: `cannot read ${file}: ${reason}` }),
      XctConfigInvalid: ({ file, problems }) =>
        new RunRefused({
          reason: [`${file} is not a valid configuration:`, ...problems.map(p => `  ${p}`)].join(
            '\n',
          ),
        }),
      UnknownRun: ({ run, runs: known }) =>
        new RunRefused({ reason: `no run "${run}"; runs: ${known.join(', ')}` }),
      UnknownDevice: ({ device, devices: known }) =>
        new RunRefused({ reason: `no device "${device}"; devices: ${known.join(', ')}` }),
      NothingToTest: ({ devices: chosen }) =>
        new RunRefused({
          reason:
            chosen.length === 0
              ? 'the chosen runs test only on physical devices: name them with --device, or add --physical'
              : `no chosen run tests on ${chosen.join(', ')}`,
        }),
      SchemesUnreadable: ({ directory: where, reason }) =>
        new RunRefused({ reason: `cannot list the schemes in ${where}: ${reason}` }),
      NoScheme: ({ run, directory: where }) =>
        new RunRefused({
          reason: `run "${run}" names no scheme, and ${where} has none: set its project, workspace or package to where the tests are`,
        }),
      SeveralSchemes: ({ run, schemes }) =>
        new RunRefused({
          reason: `run "${run}" names no scheme; name one of ${schemes.join(', ')}`,
        }),
      SimulatorRuntimeMissing: ({ platform, os, installed }) =>
        new RunRefused({
          reason:
            os === null
              ? `no ${platform} simulator runtime is installed; install one with xcodebuild -downloadPlatform ${platform}`
              : `no ${platform} ${os} simulator runtime is installed; installed: ${installed.join(', ') || 'none'}; install it with xcodebuild -downloadPlatform ${platform} -buildVersion ${os}, or set os to an installed one`,
        }),
      SimulatorModelMissing: ({ platform, os, model, models }) =>
        new RunRefused({
          reason: `no ${platform}${os === null ? '' : ` ${os}`} runtime has the model "${model}"; set model to one of: ${models.join(', ')}`,
        }),
      NotPortedYet: ({ feature }) =>
        new RunRefused({ reason: `${feature} is not ported to the TypeScript xct yet` }),
    }),
  )
  if (new Set(reports.map(report => report.destination)).size > 1) {
    yield* Console.log(formatRunsSummary(reports, took))
  }
  return reports
})

const worstOutcome = (reports: ReadonlyArray<RunReport>) =>
  reports.map(report => report.outcome).reduce(Order.max(RunOutcomeSeverity), 'passed')

const watch = Command.make(
  'watch',
  selection,
  Effect.fn('xct watch')(function* ({
    filters,
    runs,
    devices,
    physical,
    reporter,
    passWithNoTests,
  }) {
    const path = yield* Path.Path
    const fileSystem = yield* FileSystem.FileSystem
    const start = path.resolve('.')
    const all = RunTestsRequest.make({
      start,
      runs,
      devices,
      physical,
      passWithNoTests,
      updateSnapshots: false,
      filters,
      xcodebuildArgs,
    })
    const inputs = yield* Queue.unbounded<string>()
    yield* fileSystem.watch(start, { recursive: true }).pipe(
      Stream.filter(change => !isIgnoredPath(change.path)),
      Stream.runForEach(() => Queue.offer(inputs, 'change')),
      Effect.forkScoped,
    )
    const onKeys = (data: Buffer) => {
      for (const key of data.toString()) {
        if (key === CTRL_C) {
          process.kill(process.pid, 'SIGINT')
        } else {
          Queue.offerUnsafe(inputs, key)
        }
      }
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        if (process.stdin.isTTY) {
          process.stdin.setRawMode(true)
        }
        process.stdin.on('data', onKeys)
      }),
      () =>
        Effect.sync(() => {
          process.stdin.off('data', onKeys)
          process.stdin.pause()
          if (process.stdin.isTTY) {
            process.stdin.setRawMode(false)
          }
        }),
    )
    const interrupted = Effect.as(
      Effect.promise(() => stopRequested.promise),
      'interrupted' as const,
    )

    let request = all
    for (;;) {
      const reports = yield* runAndReport(request, reporter)
      if (worstOutcome(reports) === 'interrupted') {
        return yield* new RunsNotPassed({ outcome: 'interrupted' })
      }
      const failed = reports.flatMap(report =>
        report.tests.filter(test => test.status === 'failed').map(test => test.id.toString()),
      )
      yield* Console.error(
        `\n${styleText('dim', 'waiting for file changes; press ')}${[
          ['a', 'all'],
          ['f', 'failed'],
          ['u', 'update snapshots'],
          ['q', 'quit'],
        ]
          .map(([key, action]) => `${styleText('bold', key)} ${styleText('dim', action)}`)
          .join(styleText('dim', ', '))}`,
      )
      const typedMeanwhile = yield* Queue.clear(inputs)
      let next = typedMeanwhile.includes('change') ? { ...request, updateSnapshots: false } : null
      while (next === null) {
        const input = yield* Effect.raceFirst(Queue.take(inputs), interrupted)
        if (input === 'interrupted') {
          return yield* new RunsNotPassed({ outcome: 'interrupted' })
        }
        if (input === 'q') {
          return
        }
        if (input === 'f' && failed.length === 0) {
          yield* Console.error(styleText('dim', 'no failed test to run'))
        }
        next =
          input === 'change'
            ? RunTestsRequest.make({ ...request, updateSnapshots: false })
            : input === 'a'
              ? all
              : input === 'f' && failed.length > 0
                ? RunTestsRequest.make({ ...all, filters: failed, passWithNoTests: true })
                : input === 'u'
                  ? RunTestsRequest.make({ ...request, updateSnapshots: true })
                  : null
      }
      request = next
      if (process.stdout.isTTY) {
        yield* Console.log(CLEAR_SCREEN)
      }
    }
  }, Effect.scoped),
).pipe(
  Command.withDescription(
    'Run the tests, then again on every file change; keys: a all, f failed, u update snapshots, q quit.',
  ),
)

const xct = Command.make(
  'xct',
  selection,
  Effect.fn('xct')(function* ({ filters, runs, devices, physical, reporter, passWithNoTests }) {
    const path = yield* Path.Path
    const reports = yield* Effect.scoped(
      runAndReport(
        RunTestsRequest.make({
          start: path.resolve('.'),
          runs,
          devices,
          physical,
          passWithNoTests,
          updateSnapshots: false,
          filters,
          xcodebuildArgs,
        }),
        reporter,
      ),
    )
    const outcome = worstOutcome(reports)
    if (outcome !== 'passed') {
      return yield* new RunsNotPassed({ outcome })
    }
  }),
).pipe(
  Command.withDescription(
    'Run XCTest and Swift Testing tests of Apple platform projects, like vitest.',
  ),
  Command.withSubcommands([watch]),
)

Bun.plugin({
  name: '@isnifer/xct',
  setup(build) {
    build.module('@isnifer/xct', () => ({ exports: { defineConfig }, loader: 'object' }))
  },
})

Command.runWith(xct, { version: packageJson.version })(
  endOfOptions === -1 ? commandLine : commandLine.slice(0, endOfOptions),
).pipe(
  Effect.provide(
    Layer.mergeAll(
      XctConfigFile,
      XcodebuildSchemeCatalog,
      SimctlSimulatorPool,
      XcodebuildTestRunner.pipe(
        Layer.provide(Layer.succeed(XcodebuildArtifacts, { directory: XCT_CACHES })),
      ),
    ).pipe(
      Layer.provideMerge(ProcessLocks.layer(XCT_CACHES)),
      Layer.provideMerge(BunServices.layer),
    ),
  ),
  Runtime.makeRunMain(({ fiber, teardown }) => {
    let signals = 0
    const onSignal = () => {
      signals += 1
      if (signals === 1) {
        process.stderr.write(
          '\nxct: stopping the run; xcodebuild takes up to 30 seconds to cancel the tests. Ctrl-C again quits at once.\n',
        )
        stopRequested.resolve()
      } else {
        fiber.interruptUnsafe(fiber.id)
      }
    }
    fiber.addObserver(exit => {
      process.removeListener('SIGINT', onSignal)
      process.removeListener('SIGTERM', onSignal)
      teardown(exit, code => {
        if (signals > 0 || code !== 0) {
          process.exit(code)
        }
      })
    })
    process.on('SIGINT', onSignal)
    process.on('SIGTERM', onSignal)
  }),
)
