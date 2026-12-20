#!/usr/bin/env bun
import { homedir, hostname } from 'node:os'
import { styleText } from 'node:util'
import * as BunServices from '@effect/platform-bun/BunServices'
import defineConfig from '@xct/application/config/defineConfig'
import type NoScheme from '@xct/application/errors/NoScheme'
import type NotASimulatorDevice from '@xct/application/errors/NotASimulatorDevice'
import type NothingToTest from '@xct/application/errors/NothingToTest'
import type SchemesUnreadable from '@xct/application/errors/SchemesUnreadable'
import type SeveralSchemes from '@xct/application/errors/SeveralSchemes'
import type SimulatorModelMissing from '@xct/application/errors/SimulatorModelMissing'
import type SimulatorRuntimeMissing from '@xct/application/errors/SimulatorRuntimeMissing'
import type UnknownDevice from '@xct/application/errors/UnknownDevice'
import type UnknownRun from '@xct/application/errors/UnknownRun'
import type XctConfigInvalid from '@xct/application/errors/XctConfigInvalid'
import type XctConfigNotFound from '@xct/application/errors/XctConfigNotFound'
import type XctConfigUnreadable from '@xct/application/errors/XctConfigUnreadable'
import XctConfigSource from '@xct/application/ports/XctConfigSource'
import ListTestsRequest from '@xct/application/requests/ListTestsRequest'
import RunTestsRequest from '@xct/application/requests/RunTestsRequest'
import ShowSimulatorScreenRequest from '@xct/application/requests/ShowSimulatorScreenRequest'
import RunEvents from '@xct/application/services/RunEvents'
import ListTestsUseCase from '@xct/application/usecases/ListTestsUseCase'
import RunTestsUseCase from '@xct/application/usecases/RunTestsUseCase'
import ShowSimulatorScreenUseCase from '@xct/application/usecases/ShowSimulatorScreenUseCase'
import type RunReport from '@xct/domain/entities/RunReport'
import type SimulatorReserved from '@xct/domain/events/SimulatorReserved'
import RunOutcomeSeverity from '@xct/domain/value-objects/RunOutcomeSeverity'
import XctConfigFile from '@xct/infrastructure/config/XctConfigFile'
import LastFailedTestsFile from '@xct/infrastructure/lastFailed/LastFailedTestsFile'
import ProcessLocks from '@xct/infrastructure/locks/ProcessLocks'
import captureCommand from '@xct/infrastructure/process/captureCommand'
import SimctlSimulatorPool from '@xct/infrastructure/simulators/SimctlSimulatorPool'
import SimctlSimulatorScreens from '@xct/infrastructure/simulators/SimctlSimulatorScreens'
import XcodebuildArtifacts from '@xct/infrastructure/xcodebuild/XcodebuildArtifacts'
import XcodebuildSchemeCatalog from '@xct/infrastructure/xcodebuild/XcodebuildSchemeCatalog'
import XcodebuildTestRunner from '@xct/infrastructure/xcodebuild/XcodebuildTestRunner'
import { Argument, CliError, Command, Flag } from 'effect/cli'
import * as Clock from 'effect/Clock'
import * as Console from 'effect/Console'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Path from 'effect/Path'
import * as ChildProcess from 'effect/process/ChildProcess'
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Queue from 'effect/Queue'
import * as Runtime from 'effect/Runtime'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import ReportNotWritten from '#cli/errors/ReportNotWritten'
import RunRefused from '#cli/errors/RunRefused'
import RunsNotPassed from '#cli/errors/RunsNotPassed'
import chooseReporters from '#cli/report/chooseReporters'
import formatAttempt from '#cli/report/formatAttempt'
import formatGitHubAnnotations from '#cli/report/formatGitHubAnnotations'
import formatJobSummary from '#cli/report/formatJobSummary'
import formatJsonReport from '#cli/report/formatJsonReport'
import formatJunitReport from '#cli/report/formatJunitReport'
import formatRunReport from '#cli/report/formatRunReport'
import formatRunsSummary from '#cli/report/formatRunsSummary'
import formatSuites from '#cli/report/formatSuites'
import OutputFile from '#cli/report/OutputFile'
import Reporter from '#cli/report/Reporter'
import trackProgress from '#cli/report/trackProgress'
import openSimulatorPane from '#cli/rex/openSimulatorPane'
import formatScreenFrame from '#cli/sim/formatScreenFrame'
import readTerminalSize from '#cli/sim/readTerminalSize'
import isIgnoredPath from '#cli/watch/isIgnoredPath'
import packageJson from '../package.json' with { type: 'json' }

const XCT_CACHES = `${homedir()}/Library/Caches/xct`
const PROGRESS_QUIET_TIME = Duration.seconds(15)
const CTRL_C = '\u0003'
const CLEAR_SCREEN = '\u001B[2J\u001B[H'
const HOME_AND_CLEAR_LINE = '\u001B[H\u001B[2K'
const DELETE_IMAGES = '\u001B_Ga=d,q=2\u001B\\'
const HIDE_CURSOR = '\u001B[?25l'
const SHOW_CURSOR = '\u001B[?25h'
const NOT_BOOTED_RECHECK = Duration.seconds(1)
const NO_SCREEN_RECHECK = Duration.millis(500)
const NEXT_FRAME = Duration.millis(200)
const ON_GITHUB_ACTIONS = process.env.GITHUB_ACTIONS === 'true'
/** Where a document reporter writes without `--output-file`, under `.xct/<reporter>/` next to xct.config.ts, and how it names itself, as vitest writes `.vitest/json/output.json`. */
const DOCUMENTS = {
  json: { file: 'output.json', label: 'JSON' },
  junit: { file: 'output.xml', label: 'JUNIT' },
} as const
/** How this xct starts itself again: the compiled binary alone, or bun with the script in development. */
const XCT_ITSELF = Bun.main.startsWith('/$bunfs/')
  ? [process.execPath]
  : [process.execPath, Bun.main]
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
  reporters: Flag.Literals('reporter', Reporter.literals).pipe(
    Flag.withDescription(
      'default: a line per suite as each run ends; verbose: a line per test as it finishes; minimal: only what failed and the counts; json: one JSON document of every run once all are done, in .xct/json/output.json; junit: JUnit XML of every run, in .xct/junit/output.xml; github-actions: each failure as a GitHub Actions annotation, added to default on GitHub Actions when no reporter is named. Repeat for several.',
    ),
    Flag.atLeast(0),
  ),
  outputFiles: Flag.String('output-file').pipe(
    Flag.withDescription(
      'Where the json or junit reporter writes instead of .xct/, as json=<path> or junit=<path>; repeat for both.',
    ),
    Flag.filterMap(Schema.decodeUnknownOption(OutputFile), () => 'json=<path> or junit=<path>'),
    Flag.atLeast(0),
  ),
  passWithNoTests: Flag.Boolean('pass-with-no-tests').pipe(
    Flag.withDescription('Exit with 0 when no test matches.'),
    Flag.withDefault(false),
  ),
}

const validateReporters = ({
  reporters,
  outputFiles,
}: {
  readonly reporters: ReadonlyArray<Reporter>
  readonly outputFiles: ReadonlyArray<OutputFile>
}) => {
  const { documents } = chooseReporters(reporters, outputFiles, ON_GITHUB_ACTIONS)
  const named = outputFiles.map(([reporter]) => reporter)
  const unchosen = named.find(reporter =>
    documents.every(document => document.reporter !== reporter),
  )
  const twice = named.find((reporter, index) => named.indexOf(reporter) !== index)
  const message =
    unchosen !== undefined
      ? `--output-file ${unchosen}=<path> needs --reporter ${unchosen}`
      : twice !== undefined
        ? `--output-file names ${twice} twice`
        : null
  return message === null ? Effect.void : Effect.fail(new CliError.ValidationError({ message }))
}

/** What xct says when it cannot do what the command line asks, as it is. */
const refuse = (
  error:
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
    | NotASimulatorDevice,
) =>
  Match.valueTags(error, {
    XctConfigNotFound: ({ start }) =>
      new RunRefused({
        reason: `no xct.config.ts in ${start} or above; it names the devices and runs`,
      }),
    XctConfigUnreadable: ({ file, reason }) =>
      new RunRefused({ reason: `cannot read ${file}: ${reason}` }),
    XctConfigInvalid: ({ file, problems }) =>
      new RunRefused({
        reason: [
          `${file} is not a valid configuration:`,
          ...problems.map(problem => `  ${problem}`),
        ].join('\n'),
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
    NotASimulatorDevice: ({ device, simulators }) =>
      new RunRefused({
        reason: `"${device}" is not a simulator device of xct.config.ts; simulators: ${simulators.join(', ') || 'none'}`,
      }),
  })

const runAndReport = Effect.fn('runAndReport')(function* (
  request: RunTestsRequest,
  chosen: {
    readonly reporters: ReadonlyArray<Reporter>
    readonly outputFiles: ReadonlyArray<OutputFile>
  },
  onSimulatorReserved: (
    reserved: SimulatorReserved,
  ) => Effect.Effect<void, never, ChildProcessSpawner>,
) {
  const reporters = chooseReporters(chosen.reporters, chosen.outputFiles, ON_GITHUB_ACTIONS)
  const startTime = yield* Clock.currentTimeMillis
  const session = yield* Effect.gen(function* () {
    const events = yield* RunEvents
    const useCase = yield* RunTestsUseCase
    const progress = trackProgress(PROGRESS_QUIET_TIME)
    const printer = yield* events.subscribe.pipe(
      Stream.runForEach(event =>
        Match.valueTags(event, {
          TestAttempted: ({ run, attempt }) =>
            Effect.forEach(
              reporters.human,
              reporter =>
                Match.value(reporter).pipe(
                  Match.when('verbose', () => Console.log(formatAttempt(run, attempt))),
                  Match.when('default', () =>
                    Effect.flatMap(Clock.currentTimeMillis, now => {
                      const line = progress(run, attempt, now)
                      return line === null ? Effect.void : Console.log(line)
                    }),
                  ),
                  Match.when('minimal', () => Effect.void),
                  Match.exhaustive,
                ),
              { concurrency: 1, discard: true },
            ),
          SimulatorCopyTaken: ({ device, simulator, copy }) =>
            Console.error(
              `xct: ${simulator} is in use (another xct holds it, or something booted it outside xct): ${device} tests on its copy ${copy}, which has only the settings of xct.config.ts, not ones changed by hand`,
            ),
          SimulatorReserved: onSimulatorReserved,
          LiveProgressLost: ({ reason }) =>
            Console.error(`xct: the tests are reported when the run ends: ${reason}`),
          RunFinished: ({ report }) =>
            Effect.forEach(
              reporters.human,
              reporter =>
                Console.log(
                  [
                    ...(reporter === 'default' && report.tests.length > 0
                      ? [formatSuites(report)]
                      : []),
                    formatRunReport(report, request.start, reporter === 'minimal'),
                  ].join('\n'),
                ),
              { concurrency: 1, discard: true },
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
    Effect.catchTag('NoFailedTestToRun', () =>
      Effect.as(Console.error('no failed test to run'), [Duration.zero, []] as const),
    ),
    Effect.mapError(refuse),
  )
  if (new Set(reports.map(report => report.destination)).size > 1) {
    yield* Effect.forEach(
      reporters.human,
      reporter => Console.log(formatRunsSummary(reports, took, reporter === 'minimal')),
      { concurrency: 1, discard: true },
    )
  }
  const fileSystem = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const workspace = process.env.GITHUB_WORKSPACE
  if (reporters.githubActions) {
    yield* Effect.forEach(
      formatGitHubAnnotations(reports, workspace ?? null),
      command => Console.log(`\n${command}`),
      { concurrency: 1, discard: true },
    )
  }
  const summaryFile = process.env.GITHUB_STEP_SUMMARY
  if (reporters.githubActions && summaryFile !== undefined) {
    const repository = process.env.GITHUB_REPOSITORY
    const commit = process.env.GITHUB_SHA
    yield* fileSystem
      .writeFileString(
        summaryFile,
        formatJobSummary(
          reports,
          repository !== undefined && commit !== undefined && workspace !== undefined
            ? { repository, commit, workspace }
            : null,
        ),
        { flag: 'a' },
      )
      .pipe(
        Effect.catch(error =>
          Console.error(`xct: cannot write the job summary to ${summaryFile}: ${error.message}`),
        ),
      )
  }
  const configSource = yield* XctConfigSource
  const timestamp = new Date(yield* Clock.currentTimeMillis).toISOString()
  yield* Effect.forEach(
    reporters.documents,
    ({ reporter, file }) =>
      Effect.gen(function* () {
        const target =
          file === null
            ? path.join(
                (yield* configSource.find(request.start).pipe(Effect.mapError(refuse))).directory,
                '.xct',
                reporter,
                DOCUMENTS[reporter].file,
              )
            : path.resolve(file)
        const document = Match.value(reporter).pipe(
          Match.when('json', () => formatJsonReport(reports, startTime)),
          Match.when('junit', () =>
            formatJunitReport(reports, { timestamp, hostname: hostname() }),
          ),
          Match.exhaustive,
        )
        yield* fileSystem.makeDirectory(path.dirname(target), { recursive: true }).pipe(
          Effect.andThen(fileSystem.writeFileString(target, `${document}\n`)),
          Effect.mapError(
            error => new ReportNotWritten({ reporter, file: target, reason: error.message }),
          ),
        )
        yield* Console.log(`${DOCUMENTS[reporter].label} report written to ${target}`)
      }),
    { concurrency: 1, discard: true },
  )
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
    reporters,
    outputFiles,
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
      bail: 0,
      retry: null,
      repeat: null,
      iterations: null,
      lastFailed: false,
      coverage: false,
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
    const rexBlock = process.env.REX_BLOCK
    const panes = new Map<string, string>()
    yield* Effect.addFinalizer(() =>
      panes.size > 0
        ? captureCommand(ChildProcess.make('rex', ['block', 'close', ...panes.values()])).pipe(
            Effect.ignore,
          )
        : Effect.void,
    )
    const showInRex = (reserved: SimulatorReserved) => {
      const pane = `${reserved.device} ${reserved.worker}`
      return rexBlock !== undefined && process.stdout.isTTY && !panes.has(pane)
        ? openSimulatorPane(reserved, {
            anchor: rexBlock,
            below: [...panes.values()].at(-1) ?? null,
            xct: XCT_ITSELF,
            directory: start,
          }).pipe(
            Effect.flatMap(block =>
              Effect.sync(() => {
                panes.set(pane, block)
              }),
            ),
            Effect.catch(error =>
              Console.error(`xct: cannot open the simulator pane in Rex: ${error}`),
            ),
          )
        : Effect.void
    }

    let request = all
    for (;;) {
      const reports = yield* runAndReport(request, { reporters, outputFiles }, showInRex)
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
  Command.validate(input => validateReporters(input)),
)

const list = Command.make(
  'list',
  {
    filters: selection.filters,
    runs: selection.runs,
    devices: selection.devices,
    physical: selection.physical,
    json: Flag.String('json').pipe(
      Flag.withDescription(
        'Print the tests as JSON instead, as vitest list does; --json=<path> writes it to that file.',
      ),
      Flag.withOptionalValue('-'),
      Flag.optional,
    ),
  },
  Effect.fn('xct list')(
    function* ({ filters, runs, devices, physical, json }) {
      const path = yield* Path.Path
      yield* Console.error(styleText('dim', 'building each chosen run to list its tests…'))
      const listings = yield* Effect.raceFirst(
        ListTestsUseCase.use(useCase =>
          useCase.execute(
            ListTestsRequest.make({
              start: path.resolve('.'),
              runs,
              devices,
              physical,
              filters,
              xcodebuildArgs,
            }),
          ),
        ).pipe(Effect.mapError(refuse)),
        Effect.promise(() => stopRequested.promise).pipe(
          Effect.andThen(new RunsNotPassed({ outcome: 'interrupted' })),
        ),
      )
      const tests = listings.flatMap(listing =>
        listing._tag === 'Listed'
          ? listing.identifiers.map(identifier => ({ name: identifier, projectName: listing.name }))
          : [],
      )
      const reports = listings.flatMap(listing =>
        listing._tag === 'NotListed' ? [listing.report] : [],
      )
      yield* Effect.forEach(
        reports,
        report => Console.error(formatRunReport(report, path.resolve('.'), false)),
        { concurrency: 1, discard: true },
      )
      if (Option.isNone(json)) {
        yield* tests.length > 0
          ? Console.log(tests.map(test => `[${test.projectName}] ${test.name}`).join('\n'))
          : Effect.void
      } else if (json.value === '-') {
        yield* Console.log(JSON.stringify(tests, null, 2))
      } else {
        const fileSystem = yield* FileSystem.FileSystem
        const file = path.resolve(json.value)
        yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true }).pipe(
          Effect.andThen(fileSystem.writeFileString(file, JSON.stringify(tests, null, 2))),
          Effect.mapError(
            error => new ReportNotWritten({ reporter: 'json', file, reason: error.message }),
          ),
        )
      }
      const outcome = worstOutcome(reports)
      if (outcome !== 'passed') {
        return yield* new RunsNotPassed({ outcome })
      }
    },
    Effect.scoped,
    Effect.provide(ListTestsUseCase.layer.pipe(Layer.provide(RunEvents.layer))),
  ),
).pipe(
  Command.withDescription(
    'Build each chosen run once, on its first chosen device, and print its tests, one per line: the run, then the identifier.',
  ),
)

const sim = Command.make(
  'sim',
  {
    device: Argument.String('device').pipe(
      Argument.withDescription('A simulator device of the configuration.'),
    ),
    worker: Flag.Int('worker').pipe(
      Flag.withDescription(
        'Which of the simulators a run with workers tests on, from 1 in copy order.',
      ),
      Flag.withSchema(ShowSimulatorScreenRequest.fields.worker),
      Flag.withDefault(1),
    ),
  },
  Effect.fn('xct sim')(
    function* ({ device, worker }) {
      const path = yield* Path.Path
      const screens = yield* ShowSimulatorScreenUseCase.use(useCase =>
        useCase.execute(
          ShowSimulatorScreenRequest.make({ start: path.resolve('.'), device, worker }),
        ),
      ).pipe(Effect.mapError(refuse))
      const draw = (text: string) => Effect.sync(() => process.stdout.write(text))
      yield* Effect.acquireRelease(draw(`${HIDE_CURSOR}${CLEAR_SCREEN}`), () =>
        draw(`${DELETE_IMAGES}${CLEAR_SCREEN}${SHOW_CURSOR}`),
      )
      const waiting = worker === 1 ? 'its simulator to boot' : `worker ${worker} to start`
      let drawnFor = ''
      const show = screens.pipe(
        Stream.mapError(refuse),
        Stream.runForEach(screen =>
          Match.valueTags(screen, {
            NotBooted: () => {
              drawnFor = ''
              return draw(
                `${DELETE_IMAGES}${HOME_AND_CLEAR_LINE}${device}: waiting for ${waiting}`,
              ).pipe(Effect.andThen(Effect.sleep(NOT_BOOTED_RECHECK)))
            },
            NoScreen: ({ simulator }) =>
              draw(
                `${HOME_AND_CLEAR_LINE}${device} · ${simulator} does not give its screen yet`,
              ).pipe(Effect.andThen(Effect.sleep(NO_SCREEN_RECHECK))),
            Screen: ({ simulator, png }) =>
              Effect.gen(function* () {
                const size = readTerminalSize()
                const geometry = `${size.columns} ${size.rows} ${size.width} ${size.height}`
                if (geometry !== drawnFor) {
                  yield* draw(`${DELETE_IMAGES}${CLEAR_SCREEN}`)
                  drawnFor = geometry
                }
                const columns = Math.max(size.columns, 1)
                const rows = Math.max(size.rows, 2)
                yield* draw(
                  formatScreenFrame(png, `${device} · ${simulator}`, columns, rows - 1, {
                    width: Math.floor(size.width / columns),
                    height: Math.floor(size.height / rows),
                  }),
                )
                yield* Effect.sleep(NEXT_FRAME)
              }),
          }),
        ),
      )
      yield* Effect.raceFirst(
        show,
        Effect.promise(() => stopRequested.promise),
      )
    },
    Effect.scoped,
    Effect.provide(ShowSimulatorScreenUseCase.layer),
  ),
).pipe(
  Command.withDescription(
    "Show a simulator device's screen in this terminal, a few times a second, until Ctrl-C; it needs a terminal that draws Kitty graphics: Rex, Ghostty, Kitty.",
  ),
)

const xct = Command.make(
  'xct',
  {
    ...selection,
    bail: Flag.Int('bail').pipe(
      Flag.withDescription('Stop once this many tests failed; no later run starts.'),
      Flag.withSchema(RunTestsRequest.fields.bail),
      Flag.withDefault(0),
    ),
    retry: Flag.Int('retry').pipe(
      Flag.withDescription(
        "Run a failed test again up to this many times; one that passes is flaky. Overrides the run's retry.",
      ),
      Flag.optional,
      Flag.map(Option.getOrNull),
      Flag.withSchema(RunTestsRequest.fields.retry),
    ),
    repeat: Flag.Int('repeat').pipe(
      Flag.withDescription(
        "Run each test up to this many times, stopping it at its first failure, to find flaky tests. Overrides the run's retry.",
      ),
      Flag.optional,
      Flag.map(Option.getOrNull),
      Flag.withSchema(RunTestsRequest.fields.repeat),
    ),
    iterations: Flag.Int('iterations').pipe(
      Flag.withDescription(
        'Run every chosen run this many times over, one pass after the other, to catch failures that depend on the tests before.',
      ),
      Flag.optional,
      Flag.map(Option.getOrNull),
      Flag.withSchema(RunTestsRequest.fields.iterations),
    ),
    coverage: Flag.Boolean('coverage').pipe(
      Flag.withDescription(
        'Measure line coverage of every run, also of the runs whose coverage is not enabled.',
      ),
      Flag.withDefault(false),
    ),
    lastFailed: Flag.Boolean('last-failed').pipe(
      Flag.withDescription(
        'Run only the tests that failed in the last runs, on the devices where they failed.',
      ),
      Flag.withDefault(false),
    ),
    update: Flag.Boolean('update').pipe(
      Flag.withAlias('u'),
      Flag.withDescription(
        'Rewrite the snapshots that do not match their reference (swift-snapshot-testing).',
      ),
      Flag.withDefault(false),
    ),
  },
  Effect.fn('xct')(function* ({
    filters,
    runs,
    devices,
    physical,
    reporters,
    outputFiles,
    passWithNoTests,
    bail,
    retry,
    repeat,
    iterations,
    coverage,
    lastFailed,
    update,
  }) {
    const path = yield* Path.Path
    const reports = yield* Effect.scoped(
      runAndReport(
        RunTestsRequest.make({
          start: path.resolve('.'),
          runs,
          devices,
          physical,
          bail,
          retry,
          repeat,
          iterations,
          lastFailed,
          coverage,
          passWithNoTests,
          updateSnapshots: update,
          filters,
          xcodebuildArgs,
        }),
        { reporters, outputFiles },
        () => Effect.void,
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
  Command.validate(input => validateReporters(input)),
  Command.validate(({ retry, repeat }) =>
    retry !== null && repeat !== null
      ? Effect.fail(
          new CliError.ValidationError({ message: '--retry and --repeat cannot go together' }),
        )
      : Effect.void,
  ),
  Command.withSubcommands([watch, list, sim]),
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
      SimctlSimulatorScreens,
      Layer.mergeAll(XcodebuildTestRunner, LastFailedTestsFile).pipe(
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
      if (signals === 1 && (commandLine[0] === 'sim' || commandLine[0] === 'list')) {
        stopRequested.resolve()
      } else if (signals === 1) {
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
      process.removeListener('SIGHUP', onSignal)
      teardown(exit, code => {
        if (signals > 0 || code !== 0) {
          process.exit(code)
        }
      })
    })
    process.on('SIGINT', onSignal)
    process.on('SIGTERM', onSignal)
    process.on('SIGHUP', onSignal)
  }),
)
