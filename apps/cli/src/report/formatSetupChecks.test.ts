import { stripVTControlCharacters } from 'node:util'
import { describe, expect, it } from '@effect/vitest'
import SimulatorRuntimeMissing from '@xct/application/errors/SimulatorRuntimeMissing'
import formatSetupChecks from './formatSetupChecks'

const FILE = '/work/xct.config.ts'

describe(formatSetupChecks, () => {
  it('writes the file, a line per check with its mark, subject and finding, then how many problems there are', () => {
    expect(
      stripVTControlCharacters(
        formatSetupChecks(FILE, [
          { level: 'ok', finding: { _tag: 'ConfigValid' } },
          { level: 'ok', finding: { _tag: 'XcodeFound', version: 'Xcode 27.3' } },
          { level: 'warning', finding: { _tag: 'DeviceUnused', device: 'ipad' } },
          {
            level: 'failure',
            finding: {
              _tag: 'SimulatorMissing',
              device: 'ipad',
              error: new SimulatorRuntimeMissing({
                platform: 'iOS',
                os: '9.0',
                installed: ['27.3'],
              }),
            },
          },
          {
            level: 'ok',
            finding: {
              _tag: 'SimulatorFound',
              device: 'iphone',
              simulator: 'iPhone 18 Pro',
              runtime: 'iOS 27.3',
              exists: false,
            },
          },
          {
            level: 'failure',
            finding: {
              _tag: 'RunSchemeMissing',
              run: 'ui',
              scheme: 'Nope',
              schemes: ['App', 'AppUITests'],
            },
          },
        ]),
      ),
    ).toBe(
      [
        ' /work/xct.config.ts',
        ' ✓ xct.config.ts: is a valid configuration',
        ' ✓ Xcode: Xcode 27.3',
        " ! device ipad: no run tests on it: add it to a run's devices, or remove it",
        ' × device ipad: no iOS 9.0 simulator runtime is installed; installed: 27.3; install it with xcodebuild -downloadPlatform iOS -buildVersion 9.0, or set os to an installed one',
        ' ✓ device iphone: simulator iPhone 18 Pro · iOS 27.3, created on the first run',
        ' × run ui: no scheme "Nope"; there are: App, AppUITests',
        '',
        ' 2 problems',
      ].join('\n'),
    )
  })

  it('says ready when nothing failed, warnings included', () => {
    expect(
      stripVTControlCharacters(
        formatSetupChecks(FILE, [
          { level: 'ok', finding: { _tag: 'ConfigValid' } },
          {
            level: 'warning',
            finding: { _tag: 'XcodeWithoutSourceLocations', version: 'Xcode 26.0' },
          },
        ]),
      )
        .split('\n')
        .slice(-2),
    ).toStrictEqual(['', ' ready'])
  })
})
