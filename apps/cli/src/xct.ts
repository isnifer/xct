#!/usr/bin/env bun
import { homedir } from 'node:os'
import * as BunRuntime from '@effect/platform-bun/BunRuntime'
import * as BunServices from '@effect/platform-bun/BunServices'
import defineConfig from '@xct/application/config/defineConfig'
import RunTestsRequest from '@xct/application/requests/RunTestsRequest'
import RunEvents from '@xct/application/services/RunEvents'
import RunTestsUseCase from '@xct/application/usecases/RunTestsUseCase'
import RunOutcomeSeverity from '@xct/domain/value-objects/RunOutcomeSeverity'
import XctConfigFile from '@xct/infrastructure/config/XctConfigFile'
import XcodebuildArtifacts from '@xct/infrastructure/xcodebuild/XcodebuildArtifacts'
import XcodebuildSchemeCatalog from '@xct/infrastructure/xcodebuild/XcodebuildSchemeCatalog'
import XcodebuildTestRunner from '@xct/infrastructure/xcodebuild/XcodebuildTestRunner'
import { Command, Flag } from 'effect/cli'
import * as Console from 'effect/Console'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Order from 'effect/Order'
import * as Path from 'effect/Path'
import * as Stream from 'effect/Stream'
import RunRefused from '#cli/errors/RunRefused'
import RunsNotPassed from '#cli/errors/RunsNotPassed'
import formatAttempt from '#cli/report/formatAttempt'
import formatRunReport from '#cli/report/formatRunReport'
import packageJson from '../package.json' with { type: 'json' }

const xct = Command.make(
  'xct',
  {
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
    passWithNoTests: Flag.Boolean('pass-with-no-tests').pipe(
      Flag.withDescription('Exit with 0 when no test matches.'),
      Flag.withDefault(false),
    ),
  },
  Effect.fn('xct')(function* ({ runs, devices, physical, passWithNoTests }) {
    const path = yield* Path.Path
    const directory = path.resolve('.')
    const session = yield* Effect.gen(function* () {
      const events = yield* RunEvents
      const useCase = yield* RunTestsUseCase
      const printer = yield* events.subscribe.pipe(
        Stream.runForEach(event =>
          Match.valueTags(event, {
            TestAttempted: ({ attempt }) => Console.log(formatAttempt(attempt)),
            LiveProgressLost: ({ reason }) =>
              Console.error(`xct: the tests are reported when the run ends: ${reason}`),
            RunFinished: ({ report }) => Console.log(formatRunReport(report, directory)),
          }),
        ),
        Effect.forkDetach({ startImmediately: true }),
      )
      const ran = yield* Effect.exit(
        useCase.execute(
          RunTestsRequest.make({ start: directory, runs, devices, physical, passWithNoTests }),
          Effect.never,
        ),
      )
      return { printer, ran }
    }).pipe(Effect.provide(RunTestsUseCase.layer.pipe(Layer.provideMerge(RunEvents.layer))))
    yield* Fiber.join(session.printer)

    const reports = yield* session.ran.pipe(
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
        NotPortedYet: ({ feature }) =>
          new RunRefused({ reason: `${feature} is not ported to the TypeScript xct yet` }),
      }),
    )
    const outcome = reports
      .map(report => report.outcome)
      .reduce(Order.max(RunOutcomeSeverity), 'passed')
    if (outcome !== 'passed') {
      return yield* new RunsNotPassed({ outcome })
    }
  }),
).pipe(
  Command.withDescription(
    'Run XCTest and Swift Testing tests of Apple platform projects, like vitest.',
  ),
)

Bun.plugin({
  name: '@isnifer/xct',
  setup(build) {
    build.module('@isnifer/xct', () => ({ exports: { defineConfig }, loader: 'object' }))
  },
})

xct.pipe(
  Command.run({ version: packageJson.version }),
  Effect.provide(
    Layer.mergeAll(
      XctConfigFile,
      XcodebuildSchemeCatalog,
      XcodebuildTestRunner.pipe(
        Layer.provide(
          Layer.succeed(XcodebuildArtifacts, { directory: `${homedir()}/Library/Caches/xct` }),
        ),
      ),
    ).pipe(Layer.provideMerge(BunServices.layer)),
  ),
  BunRuntime.runMain,
)
