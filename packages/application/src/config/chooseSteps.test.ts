import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import chooseSteps from './chooseSteps'
import decodeXctConfig from './decodeXctConfig'

const config = decodeXctConfig(
  {
    macs: { mac: {} },
    simulators: {
      ipad: { platform: 'iOS', model: 'iPad' },
      tv: { platform: 'tvOS', model: 'Apple TV' },
    },
    physicalDevices: { 'living-room': { platform: 'tvOS', udid: '1' } },
    runs: [
      { name: 'unit', devices: ['mac', 'ipad'] },
      { name: 'tv', devices: ['tv', 'living-room'] },
      { name: 'device', devices: ['living-room'] },
    ],
  },
  '/work/xct.config.ts',
)
const stepsOf = (choice: Parameters<typeof chooseSteps>[1]) =>
  Effect.gen(function* () {
    const steps = yield* chooseSteps(yield* config, choice)
    return steps.map(({ run, device }) => `${run.name} · ${device.name}`)
  })
const refusalOf = (choice: Parameters<typeof chooseSteps>[1]) =>
  Effect.flatMap(config, decoded => Effect.flip(chooseSteps(decoded, choice)))

describe(chooseSteps, () => {
  it.effect('never tests on a physical device when nothing is named', () =>
    Effect.gen(function* () {
      expect(yield* stepsOf({ runs: [], devices: [], physical: false })).toStrictEqual([
        'unit · mac',
        'unit · ipad',
        'tv · tv',
      ])
    }),
  )

  it.effect('adds the physical devices of the chosen runs with physical', () =>
    Effect.gen(function* () {
      expect(yield* stepsOf({ runs: ['tv'], devices: [], physical: true })).toStrictEqual([
        'tv · tv',
        'tv · living-room',
      ])
    }),
  )

  it.effect('tests on exactly the named devices', () =>
    Effect.gen(function* () {
      expect(yield* stepsOf({ runs: [], devices: ['living-room'], physical: false })).toStrictEqual(
        ['tv · living-room', 'device · living-room'],
      )
    }),
  )

  it.effect('refuses runs that test only on physical devices nobody named', () =>
    Effect.gen(function* () {
      expect(yield* refusalOf({ runs: ['device'], devices: [], physical: false })).toMatchObject({
        _tag: 'NothingToTest',
        devices: [],
      })
    }),
  )

  it.effect('refuses a device none of the chosen runs tests on', () =>
    Effect.gen(function* () {
      expect(yield* refusalOf({ runs: ['unit'], devices: ['tv'], physical: false })).toMatchObject({
        _tag: 'NothingToTest',
        devices: ['tv'],
      })
    }),
  )

  it.effect('refuses an unknown run or device with the known ones', () =>
    Effect.gen(function* () {
      expect([
        yield* refusalOf({ runs: ['ui'], devices: [], physical: false }),
        yield* refusalOf({ runs: [], devices: ['phone'], physical: false }),
      ]).toMatchObject([
        { _tag: 'UnknownRun', run: 'ui', runs: ['unit', 'tv', 'device'] },
        { _tag: 'UnknownDevice', device: 'phone', devices: ['ipad', 'living-room', 'mac', 'tv'] },
      ])
    }),
  )
})
