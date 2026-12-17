import { describe, expect, it } from '@effect/vitest'
import SimulatorModelMissing from '@xct/application/errors/SimulatorModelMissing'
import SimulatorRuntimeMissing from '@xct/application/errors/SimulatorRuntimeMissing'
import * as Effect from 'effect/Effect'
import chooseSimulator from './chooseSimulator'
import type SimulatorCatalog from './SimulatorCatalog'

const catalog: SimulatorCatalog = {
  runtimes: [
    {
      identifier: 'rt.iOS-18-3',
      platform: 'iOS',
      version: '18.3.1',
      isAvailable: true,
      supportedDeviceTypes: [{ name: 'iPhone 16', identifier: 'dt.iPhone-16' }],
    },
    {
      identifier: 'rt.iOS-27-0',
      platform: 'iOS',
      version: '27.0',
      isAvailable: true,
      supportedDeviceTypes: [
        { name: 'iPhone 18', identifier: 'dt.iPhone-18' },
        { name: 'iPad Air', identifier: 'dt.iPad-Air' },
      ],
    },
    {
      identifier: 'rt.iOS-27-2-special',
      platform: 'iOS',
      version: '27.2',
      isAvailable: true,
      supportedDeviceTypes: [{ name: 'iPhone Duo', identifier: 'dt.iPhone-Duo' }],
    },
    {
      identifier: 'rt.iOS-9-0',
      platform: 'iOS',
      version: '9.0',
      isAvailable: false,
      supportedDeviceTypes: [],
    },
  ],
  devices: {
    'rt.iOS-27-0': [
      {
        udid: '1',
        dataPath: '/data/1',
        name: 'iPhone 18',
        state: 'Shutdown',
        isAvailable: true,
        deviceTypeIdentifier: 'dt.iPhone-18',
      },
      {
        udid: '2',
        dataPath: '/data/2',
        name: "Someone's iPad",
        state: 'Booted',
        isAvailable: true,
        deviceTypeIdentifier: 'dt.iPad-Air',
      },
      {
        udid: '3',
        dataPath: '/data/3',
        name: 'Team iPad',
        state: 'Booted',
        isAvailable: true,
        deviceTypeIdentifier: 'dt.iPad-Air',
      },
    ],
  },
}

describe(chooseSimulator, () => {
  it.effect(
    'takes the simulator named like the model on the newest runtime that has the model',
    () =>
      Effect.gen(function* () {
        expect(
          yield* chooseSimulator(catalog, { platform: 'iOS', model: 'iPhone 18', os: '27' }, 1),
        ).toStrictEqual({
          _tag: 'Existing',
          udid: '1',
          name: 'iPhone 18',
          runtimeName: 'iOS 27.0',
          booted: false,
        })
      }),
  )

  it.effect('never takes a simulator with another name, and creates its own', () =>
    Effect.gen(function* () {
      expect(
        yield* chooseSimulator(catalog, { platform: 'iOS', model: 'iPad Air' }, 1),
      ).toStrictEqual({
        _tag: 'Create',
        name: 'iPad Air',
        deviceType: 'dt.iPad-Air',
        runtime: 'rt.iOS-27-0',
        runtimeName: 'iOS 27.0',
      })
    }),
  )

  it.effect('finds a named simulator, or creates it', () =>
    Effect.gen(function* () {
      expect([
        yield* chooseSimulator(
          catalog,
          { platform: 'iOS', model: 'iPad Air', simulator: 'Team iPad' },
          1,
        ),
        yield* chooseSimulator(
          catalog,
          { platform: 'iOS', model: 'iPhone 16', os: '18.3', simulator: 'Old iPhone' },
          1,
        ),
      ]).toStrictEqual([
        {
          _tag: 'Existing',
          udid: '3',
          name: 'Team iPad',
          runtimeName: 'iOS 27.0',
          booted: true,
        },
        {
          _tag: 'Create',
          name: 'Old iPhone',
          deviceType: 'dt.iPhone-16',
          runtime: 'rt.iOS-18-3',
          runtimeName: 'iOS 18.3.1',
        },
      ])
    }),
  )

  it.effect('names a copy with its number after the name', () =>
    Effect.gen(function* () {
      expect(
        yield* chooseSimulator(
          catalog,
          { platform: 'iOS', model: 'iPad Air', simulator: 'Team iPad' },
          2,
        ),
      ).toStrictEqual({
        _tag: 'Create',
        name: 'Team iPad 2',
        deviceType: 'dt.iPad-Air',
        runtime: 'rt.iOS-27-0',
        runtimeName: 'iOS 27.0',
      })
    }),
  )

  it.effect(
    'names a missing runtime with the installed ones, and a missing model with the ones there are',
    () =>
      Effect.gen(function* () {
        expect([
          yield* Effect.flip(chooseSimulator(catalog, { platform: 'tvOS', model: 'Apple TV' }, 1)),
          yield* Effect.flip(
            chooseSimulator(catalog, { platform: 'iOS', model: 'iPhone 18', os: '9.0' }, 1),
          ),
          yield* Effect.flip(
            chooseSimulator(catalog, { platform: 'iOS', model: 'iPhone 16', os: '27' }, 1),
          ),
        ]).toStrictEqual([
          new SimulatorRuntimeMissing({ platform: 'tvOS', os: null, installed: [] }),
          new SimulatorRuntimeMissing({
            platform: 'iOS',
            os: '9.0',
            installed: ['18.3.1', '27.0', '27.2'],
          }),
          new SimulatorModelMissing({
            platform: 'iOS',
            os: '27',
            model: 'iPhone 16',
            models: ['iPad Air', 'iPhone 18', 'iPhone Duo'],
          }),
        ])
      }),
  )

  it.effect('takes the newest runtime by its numbers, 27.10 after 27.9', () =>
    Effect.gen(function* () {
      const iPhone18 = [{ name: 'iPhone 18', identifier: 'dt.iPhone-18' }]

      expect(
        yield* chooseSimulator(
          {
            runtimes: [
              {
                identifier: 'rt.27-9',
                platform: 'iOS',
                version: '27.9',
                isAvailable: true,
                supportedDeviceTypes: iPhone18,
              },
              {
                identifier: 'rt.27-10',
                platform: 'iOS',
                version: '27.10',
                isAvailable: true,
                supportedDeviceTypes: iPhone18,
              },
            ],
            devices: {},
          },
          { platform: 'iOS', model: 'iPhone 18' },
          1,
        ),
      ).toMatchObject({ _tag: 'Create', runtime: 'rt.27-10' })
    }),
  )

  it.effect('never takes a simulator of its name that is unavailable or of another model', () =>
    Effect.gen(function* () {
      expect(
        yield* chooseSimulator(
          {
            ...catalog,
            devices: {
              'rt.iOS-27-0': [
                {
                  udid: '1',
                  dataPath: '/data/1',
                  name: 'iPhone 18',
                  state: 'Shutdown',
                  isAvailable: false,
                  deviceTypeIdentifier: 'dt.iPhone-18',
                },
                {
                  udid: '2',
                  dataPath: '/data/2',
                  name: 'iPhone 18',
                  state: 'Shutdown',
                  isAvailable: true,
                  deviceTypeIdentifier: 'dt.iPad-Air',
                },
              ],
            },
          },
          { platform: 'iOS', model: 'iPhone 18' },
          1,
        ),
      ).toMatchObject({ _tag: 'Create', name: 'iPhone 18' })
    }),
  )
})
