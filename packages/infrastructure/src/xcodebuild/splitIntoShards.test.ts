import { describe, expect, it } from '@effect/vitest'
import splitIntoShards from './splitIntoShards'

describe(splitIntoShards, () => {
  it('keeps suites whole, and gives the longest first to the least loaded worker', () => {
    expect(
      splitIntoShards(
        ['T/Slow/a()', 'T/Slow/b()', 'T/Mid/a()', 'T/Fast/a()', 'T/Fast/b()', 'T/Fast/c()'],
        2,
        {
          'T/Slow/a()': 50,
          'T/Slow/b()': 40,
          'T/Mid/a()': 60,
          'T/Fast/a()': 10,
          'T/Fast/b()': 10,
          'T/Fast/c()': 10,
        },
      ),
    ).toStrictEqual([
      ['T/Slow/a()', 'T/Slow/b()'],
      ['T/Mid/a()', 'T/Fast/a()', 'T/Fast/b()', 'T/Fast/c()'],
    ])
  })

  it('counts a test without a duration as the mean of the known ones', () => {
    expect(
      splitIntoShards(['T/New/a()', 'T/Old/a()', 'T/Old/b()'], 2, {
        'T/Old/a()': 3,
        'T/Old/b()': 1,
      }),
    ).toStrictEqual([['T/Old/a()', 'T/Old/b()'], ['T/New/a()']])
  })

  it('uses no more workers than suites', () => {
    expect(splitIntoShards(['T/Only/a()', 'T/Only/b()'], 4, {})).toStrictEqual([
      ['T/Only/a()', 'T/Only/b()'],
    ])
  })

  it('puts suites of the same time in the order of their names', () => {
    expect(splitIntoShards(['T/B/a()', 'T/A/a()', 'T/C/a()'], 2, {})).toStrictEqual([
      ['T/A/a()', 'T/C/a()'],
      ['T/B/a()'],
    ])
  })

  it('gives no worker an empty share when earlier suites took no time', () => {
    expect(
      splitIntoShards(['T/A/a()', 'T/B/a()'], 2, { 'T/A/a()': 0, 'T/B/a()': 0 }),
    ).toStrictEqual([['T/A/a()', 'T/B/a()']])
  })
})
