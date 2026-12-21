import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import decodeXctConfig from './decodeXctConfig'
import { KNOWN_MODELS, KNOWN_VERSIONS } from './knownSimulators.generated'

const FILE = '/work/xct.config.ts'
const problemsOf = (input: unknown) =>
  decodeXctConfig(input, FILE).pipe(
    Effect.flip,
    Effect.map(error => error.problems),
  )
const withOneRun = (devices: object) => ({ ...devices, runs: [{ name: 'ui', devices: ['phone'] }] })

describe(decodeXctConfig, () => {
  it.effect('reads devices and runs, a run taking the defaults it leaves out', () =>
    Effect.gen(function* () {
      expect(
        yield* decodeXctConfig(
          {
            macs: { mac: {} },
            simulators: {
              ipad: {
                platform: 'iOS',
                model: 'iPad Pro 11-inch (M4)',
                os: '26.2',
                simulator: 'Team iPad',
                settings: { hardwareKeyboard: false, passwordAutoFill: false },
              },
            },
            physicalDevices: { 'living-room': { platform: 'tvOS', udid: '00008110-0001' } },
            runs: [
              { name: 'unit', package: 'Packages', devices: ['mac'] },
              {
                name: 'ui',
                project: 'App.xcodeproj',
                scheme: 'AppUITests',
                devices: ['ipad', 'living-room'],
                xcodebuildArgs: ['A=1'],
                testEnvironment: { SNAPSHOT_TESTING_RECORD: 'all' },
                retry: 2,
                coverage: { enabled: true, lines: 80 },
              },
            ],
          },
          FILE,
        ),
      ).toStrictEqual({
        macs: { mac: {} },
        simulators: {
          ipad: {
            platform: 'iOS',
            model: 'iPad Pro 11-inch (M4)',
            os: '26.2',
            simulator: 'Team iPad',
            settings: { hardwareKeyboard: false, passwordAutoFill: false },
          },
        },
        physicalDevices: { 'living-room': { platform: 'tvOS', udid: '00008110-0001' } },
        runs: [
          {
            name: 'unit',
            package: 'Packages',
            devices: ['mac'],
            xcodebuildArgs: [],
            testEnvironment: {},
            slowTestThreshold: 300,
            retry: 0,
            workers: 1,
            coverage: { enabled: false },
          },
          {
            name: 'ui',
            project: 'App.xcodeproj',
            scheme: 'AppUITests',
            devices: ['ipad', 'living-room'],
            xcodebuildArgs: ['A=1'],
            testEnvironment: { SNAPSHOT_TESTING_RECORD: 'all' },
            slowTestThreshold: 300,
            retry: 2,
            workers: 1,
            coverage: { enabled: true, lines: 80 },
          },
        ],
      })
    }),
  )

  it.effect('names every problem of the shape at once, each with its path', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf({
          macs: { mac: {}, desk: { platform: 'macOS' } },
          simulators: {
            none: { platform: 'iOS' },
            laptop: { platform: 'macOS', model: 'x' },
            sim: { platform: 'iOS', model: 'iPhone', color: 'red' },
            old: { platform: 'iOS', model: 'iPhone', os: 'latest' },
          },
          physicalDevices: { phone: { platform: 'iOS', model: 'iPhone' } },
          runs: [
            { name: 'Unit', devices: ['mac'] },
            { name: 'ws', workspace: 'A.xcodeproj', devices: ['mac'] },
            { name: 'pj', project: 'A.xcworkspace', devices: ['mac'] },
            { name: 'args', devices: ['mac'], xcodebuildArgs: 'A=1' },
            { name: 'env', devices: ['mac'], testEnvironment: { A: 1 } },
            { name: 'slow', devices: ['mac'], slowTestThreshold: 0, retry: -1, workers: 0 },
            {
              name: 'cov',
              devices: ['mac'],
              coverage: { enabled: 1, lines: 120, targets: [], branches: 5 },
            },
          ],
          extra: 1,
        }),
      ).toStrictEqual([
        'extra Expected no excess property',
        'macs.desk.platform is not a key of a Mac: a Mac takes no keys',
        'simulators.none.model Missing key',
        'simulators.laptop.platform Expected "iOS" | "tvOS" | "watchOS" | "visionOS"',
        'simulators.sim.color Expected no excess property',
        'simulators.old.os "latest" is not a version like "26.2" or "26"',
        'physicalDevices.phone.model Expected no excess property',
        'physicalDevices.phone.udid Missing key',
        'runs[0].name must be lower case letters, digits and dashes, starting with a letter or a digit',
        'runs[1].workspace "A.xcodeproj" is not an .xcworkspace',
        'runs[2].project "A.xcworkspace" is not an .xcodeproj',
        'runs[3].xcodebuildArgs Expected array',
        'runs[4].testEnvironment.A Expected string',
        'runs[5].slowTestThreshold Expected a value greater than 0',
        'runs[5].retry Expected a value greater than or equal to 0',
        'runs[5].workers Expected a value greater than or equal to 1',
        'runs[6].coverage.branches Expected no excess property',
        'runs[6].coverage.enabled Expected boolean',
        'runs[6].coverage.lines Expected a value between 0 and 100',
        'runs[6].coverage.targets Expected a value with a length of at least 1',
      ])
    }),
  )

  it.effect('takes names typed on the command line and variable names of the environment', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf({
          macs: { mac: {}, Desk: {} },
          runs: [
            { name: 'a', devices: ['mac'] },
            { name: 'ipad-pro-2', devices: ['mac'] },
            { name: '9', devices: ['mac'] },
            { name: '-a', devices: ['mac'] },
            { name: 'a_b', devices: ['mac'] },
            { name: 'a b', devices: ['mac'] },
            { name: '', devices: ['mac'] },
            {
              name: 'env',
              devices: ['mac'],
              testEnvironment: { '_OK': '1', 'A1': '1', '1A': 'x', 'A-B': 'x' },
            },
          ],
        }),
      ).toStrictEqual([
        'macs.Desk must be lower case letters, digits and dashes, starting with a letter or a digit',
        'runs[3].name must be lower case letters, digits and dashes, starting with a letter or a digit',
        'runs[4].name must be lower case letters, digits and dashes, starting with a letter or a digit',
        'runs[5].name must be lower case letters, digits and dashes, starting with a letter or a digit',
        'runs[6].name must be lower case letters, digits and dashes, starting with a letter or a digit',
        'runs[7].testEnvironment.1A is not a variable name: letters, digits and underscores, not starting with a digit',
        'runs[7].testEnvironment.A-B is not a variable name: letters, digits and underscores, not starting with a digit',
      ])
    }),
  )

  it.effect('takes a run in one of a project, a workspace and a package', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf({
          macs: { mac: {} },
          runs: [{ name: 'unit', project: 'A.xcodeproj', package: 'p', devices: ['mac'] }],
        }),
      ).toStrictEqual([
        'runs[0] takes one of project, workspace and package, not project and package',
      ])
    }),
  )

  it.effect('takes a simulator OS of one to three numbers', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf(
          withOneRun({
            simulators: Object.fromEntries(
              ['26', '26.2', '18.3.1', '', '26.', '1.2.3.4', '２６'].map((os, index) => [
                `phone-${index}`,
                { platform: 'iOS', model: 'iPhone', os },
              ]),
            ),
          }),
        ),
      ).toStrictEqual([
        'simulators.phone-3.os "" is not a version like "26.2" or "26"',
        'simulators.phone-4.os "26." is not a version like "26.2" or "26"',
        'simulators.phone-5.os "1.2.3.4" is not a version like "26.2" or "26"',
        'simulators.phone-6.os "２６" is not a version like "26.2" or "26"',
      ])
    }),
  )

  it.effect('declares every device of a run once, under one name, and names every run once', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf({
          macs: { mac: {} },
          simulators: {
            ipad: { platform: 'iOS', model: 'iPad' },
            mac: { platform: 'iOS', model: 'x' },
          },
          physicalDevices: { ipad: { platform: 'iOS', udid: '1' } },
          runs: [
            { name: 'a', devices: ['mac', 'watch', 'mac'] },
            { name: 'a', devices: [] },
          ],
        }),
      ).toStrictEqual([
        'simulators.mac "mac" names another device too',
        'physicalDevices.ipad "ipad" names another device too',
        'runs[0].devices[1] "watch" is not a device of macs, simulators or physicalDevices: ipad, mac',
        'runs[0].devices[2] "mac" is listed twice',
        'runs[1].devices needs at least one of ipad, mac',
        'runs[1].name "a" names another run too',
      ])
    }),
  )

  it.effect('needs at least one run in an object', () =>
    Effect.gen(function* () {
      expect([
        yield* problemsOf({}),
        yield* problemsOf({ runs: [] }),
        yield* problemsOf([]),
      ]).toStrictEqual([
        ['runs Missing key'],
        ['runs needs at least one run, e.g. { name: "tests", devices: ["mac"] }'],
        ['Expected object'],
      ])
    }),
  )

  it.effect('takes the settings of a simulator its platform has', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf(
          withOneRun({
            simulators: {
              phone: {
                platform: 'iOS',
                model: 'iPhone',
                settings: {
                  appearance: 'dim',
                  contentSize: 'huge',
                  hardwareKeyboard: 0,
                  keyboard: false,
                },
              },
            },
          }),
        ),
      ).toStrictEqual([
        'simulators.phone.settings.keyboard Expected no excess property',
        'simulators.phone.settings.hardwareKeyboard Expected boolean',
        'simulators.phone.settings.appearance Expected "light" | "dark"',
        `simulators.phone.settings.contentSize Expected ${[
          'extra-small',
          'small',
          'medium',
          'large',
          'extra-large',
          'extra-extra-large',
          'extra-extra-extra-large',
          'accessibility-medium',
          'accessibility-large',
          'accessibility-extra-large',
          'accessibility-extra-extra-large',
          'accessibility-extra-extra-extra-large',
        ]
          .map(size => `"${size}"`)
          .join(' | ')}`,
      ])
    }),
  )

  it.effect('takes the subsystem logging levels log config takes', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf(
          withOneRun({
            simulators: {
              tv: {
                platform: 'tvOS',
                model: 'Apple TV',
                settings: {
                  logging: {
                    'com.apple.dt.xctest': 'off',
                    'com.example.app': 'debug',
                  },
                },
              },
              phone: {
                platform: 'iOS',
                model: 'iPhone',
                settings: {
                  logging: { 'com.apple.dt.xctest': 'verbose' },
                },
              },
              bad: {
                platform: 'iOS',
                model: 'iPhone',
                settings: {
                  logging: { '-bad': 'off' },
                },
              },
              pad: { platform: 'iOS', model: 'iPad', settings: { logging: {} } },
            },
          }),
        ),
      ).toStrictEqual([
        'simulators.phone.settings.logging.com.apple.dt.xctest Expected "off" | "default" | "info" | "debug"',
        'simulators.bad.settings.logging.-bad "-bad" cannot start with "-"',
        'simulators.pad.settings.logging must name at least one subsystem',
      ])
    }),
  )

  it.effect('refuses the settings iOS alone has on another platform', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf(
          withOneRun({
            simulators: {
              tv: {
                platform: 'tvOS',
                model: 'Apple TV',
                settings: { passwordAutoFill: false, appearance: 'dark', reduceMotion: true },
              },
            },
          }),
        ),
      ).toStrictEqual([
        'simulators.tv.settings.passwordAutoFill exists only on iOS',
        'simulators.tv.settings.appearance exists only on iOS',
      ])
    }),
  )

  it.effect('takes the status bar overrides simctl takes', () =>
    Effect.gen(function* () {
      expect(
        yield* problemsOf(
          withOneRun({
            simulators: {
              phone: {
                platform: 'iOS',
                model: 'iPhone',
                settings: {
                  statusBar: {
                    dataNetwork: '6g',
                    wifiBars: 4,
                    batteryLevel: 50.5,
                    cellularBars: true,
                    clock: '9:41',
                  },
                },
              },
              pad: { platform: 'iOS', model: 'iPad', settings: { statusBar: {} } },
            },
          }),
        ),
      ).toStrictEqual([
        'simulators.phone.settings.statusBar.clock Expected no excess property',
        'simulators.phone.settings.statusBar.dataNetwork Expected "hide" | "wifi" | "3g" | "4g" | "lte" | "lte-a" | "lte+" | "5g" | "5g+" | "5g-uwb" | "5g-uc"',
        'simulators.phone.settings.statusBar.wifiBars Expected a value between 0 and 3',
        'simulators.phone.settings.statusBar.cellularBars Expected number',
        'simulators.phone.settings.statusBar.batteryLevel Expected an integer',
        'simulators.pad.settings.statusBar must have at least one override',
      ])
    }),
  )

  it.effect('takes a status bar time as text, or as a date with fractions of a second', () =>
    Effect.gen(function* () {
      const times = [
        '9:41',
        'Mon 9:41',
        '2026-12-14T05:41:00.000Z',
        '2026-12-14T09:41:00.000+04:00',
        '2026-12-14T05:41:00Z',
        '2026-12-14T09:41:00+04:00',
        '2026-12-14',
        '2026-13-14T05:41:00.000Z',
      ]

      expect(
        yield* problemsOf(
          withOneRun({
            simulators: Object.fromEntries(
              times.map((time, index) => [
                `phone-${index}`,
                { platform: 'iOS', model: 'iPhone', settings: { statusBar: { time } } },
              ]),
            ),
          }),
        ),
      ).toStrictEqual(
        times
          .slice(4)
          .map(
            (time, index) =>
              `simulators.phone-${index + 4}.settings.statusBar.time "${time}" is a date simctl refuses: write it with fractions of a second, e.g. "2026-12-14T05:41:00.000Z", or text such as "9:41"`,
          ),
      )
    }),
  )

  it.effect('takes every simulator model and OS version it suggests, sorted and each once', () =>
    Effect.gen(function* () {
      const simulators = Object.fromEntries(
        KNOWN_VERSIONS.flatMap((os, versionIndex) =>
          KNOWN_MODELS.map((model, modelIndex) => [
            `sim-${versionIndex}-${modelIndex}`,
            { platform: 'iOS', model, os },
          ]),
        ),
      )
      yield* decodeXctConfig(
        { simulators, runs: [{ name: 'ui', devices: Object.keys(simulators) }] },
        FILE,
      )

      expect([
        KNOWN_MODELS.length > 0 && KNOWN_VERSIONS.length > 0,
        KNOWN_MODELS.toSorted((a, b) => a.localeCompare(b)),
        new Set(KNOWN_MODELS).size,
        KNOWN_VERSIONS.toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true })),
        new Set(KNOWN_VERSIONS).size,
      ]).toStrictEqual([
        true,
        [...KNOWN_MODELS],
        KNOWN_MODELS.length,
        [...KNOWN_VERSIONS],
        KNOWN_VERSIONS.length,
      ])
    }),
  )
})
