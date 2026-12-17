import { stripVTControlCharacters } from 'node:util'
import { describe, expect, it } from '@effect/vitest'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import trackProgress from './trackProgress'

const attempt = (identifier: string, status: TestAttempt['status']) =>
  TestAttempt.make({
    id: TestId.fromIdentifier('AppUITests', identifier),
    status,
    duration: Duration.seconds(4),
  })

describe(trackProgress, () => {
  it('tells the counts of a run so far once it showed nothing for the quiet time, each run on its own', () => {
    const progress = trackProgress(Duration.seconds(15))
    const lines = [
      progress('ui · iphone', attempt('CounterTests/addsOne()', 'failed'), 0),
      progress('ui · apple-tv', attempt('CounterTests/addsOne()', 'passed'), 10_000),
      progress('ui · iphone', attempt('CounterTests/addsTwo()', 'passed'), 14_999),
      progress('ui · iphone', attempt('CounterTests/addsOne()', 'passed'), 15_000),
      progress('ui · iphone', attempt('CounterTests/addsTen()', 'failed'), 16_000),
      progress('ui · apple-tv', attempt('CounterTests/addsTwo()', 'passed'), 25_000),
    ]

    expect(
      lines.map(line => (line === null ? null : stripVTControlCharacters(line))),
    ).toStrictEqual([
      null,
      null,
      null,
      ' |ui · iphone| 2 tests done, 0 failed',
      null,
      ' |ui · apple-tv| 2 tests done, 0 failed',
    ])
  })
})
