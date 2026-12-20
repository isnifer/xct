import type NoScheme from '@xct/application/errors/NoScheme'
import type NoSchemeToTest from '@xct/application/errors/NoSchemeToTest'
import type NotASimulatorDevice from '@xct/application/errors/NotASimulatorDevice'
import type NothingToTest from '@xct/application/errors/NothingToTest'
import type NoXcodeContainer from '@xct/application/errors/NoXcodeContainer'
import type SchemesUnreadable from '@xct/application/errors/SchemesUnreadable'
import type SeveralSchemes from '@xct/application/errors/SeveralSchemes'
import type SimulatorModelMissing from '@xct/application/errors/SimulatorModelMissing'
import type SimulatorRuntimeMissing from '@xct/application/errors/SimulatorRuntimeMissing'
import type UnknownDevice from '@xct/application/errors/UnknownDevice'
import type UnknownRun from '@xct/application/errors/UnknownRun'
import type XctConfigExists from '@xct/application/errors/XctConfigExists'
import type XctConfigInvalid from '@xct/application/errors/XctConfigInvalid'
import type XctConfigNotFound from '@xct/application/errors/XctConfigNotFound'
import type XctConfigUnreadable from '@xct/application/errors/XctConfigUnreadable'
import * as Match from 'effect/Match'
import RunRefused from './RunRefused'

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
    | NotASimulatorDevice
    | XctConfigExists
    | NoXcodeContainer
    | NoSchemeToTest,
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
    XctConfigExists: ({ file }) =>
      new RunRefused({ reason: `${file} exists: edit it, or delete it to start over` }),
    NoXcodeContainer: ({ directory }) =>
      new RunRefused({
        reason: `no Xcode project, workspace or Package.swift in ${directory} or the two levels below it: run xct init where the tests are`,
      }),
    NoSchemeToTest: ({ path }) =>
      new RunRefused({
        reason: `${path} has no scheme: open it in Xcode once, or share a scheme`,
      }),
  })

export default refuse
