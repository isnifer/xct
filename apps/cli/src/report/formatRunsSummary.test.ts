import { stripVTControlCharacters } from 'node:util'
import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import Snapshot from '@xct/domain/value-objects/Snapshot'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import formatRunsSummary from './formatRunsSummary'

const WHY = Issue.make({
  message: 'XCTAssertEqual failed: ("1") is not equal to ("2")',
  location: null,
})
const test = (identifier: string, status: TestResult['status']) =>
  TestResult.make({
    id: TestId.fromIdentifier('AppUITests', identifier),
    status,
    duration: Duration.seconds(4),
    issues: status === 'failed' ? [WHY] : [],
    failedAttempts: 0,
    attachments: [],
  })
const snapshot = (change: Snapshot['change']) =>
  Snapshot.make({
    test: TestId.fromIdentifier('AppUITests', 'CounterTests/addsOne()'),
    change,
    file: null,
  })
const report = (device: string, fields: Partial<RunReport>) =>
  RunReport.make({
    name: `ui · ${device}`,
    scheme: 'App',
    destination: `${device} · iOS 27.3`,
    slowTestThreshold: Duration.millis(300),
    ending: 'tested',
    buildDuration: Duration.seconds(10),
    testDuration: Duration.seconds(50),
    tests: [],
    errors: [],
    snapshots: [],
    coverage: null,
    passesWithNoTests: false,
    retries: 0,
    iteration: null,
    log: `/caches/ui-${device}/test.log`,
    ...fields,
  })

describe(formatRunsSummary, () => {
  it('writes a line per run, the counts of them all, and the time the devices took side by side', () => {
    expect(
      stripVTControlCharacters(
        formatRunsSummary(
          [
            report('iphone', {
              tests: [
                test('CounterTests/addsOne()', 'passed'),
                test('CounterTests/addsTwo()', 'failed'),
              ],
            }),
            report('apple-tv', {
              tests: [
                test('CounterTests/addsOne()', 'passed'),
                test('CounterTests/skips()', 'skipped'),
              ],
            }),
            report('ipad', { ending: 'buildFailed', testDuration: Duration.zero, errors: [WHY] }),
          ],
          Duration.seconds(75),
          false,
        ),
      ),
    ).toBe(
      [
        '',
        ' × ui · iphone · 1 failed | 1 passed (2) 1m 0s',
        ' ✓ ui · apple-tv · 1 passed | 1 skipped (2) 1m 0s',
        ' × ui · ipad · build failed 10.00s',
        '',
        ' Tests     1 failed | 2 passed | 1 skipped (4)',
        ' Duration  1m 15s',
      ].join('\n'),
    )
  })

  it('writes no durations for the minimal reporter', () => {
    expect(
      stripVTControlCharacters(
        formatRunsSummary(
          [
            report('iphone', { tests: [test('CounterTests/addsOne()', 'passed')] }),
            report('ipad', { ending: 'buildFailed', testDuration: Duration.zero, errors: [WHY] }),
          ],
          Duration.seconds(75),
          true,
        ),
      ),
    ).toBe(
      [
        '',
        ' ✓ ui · iphone · 1 passed (1)',
        ' × ui · ipad · build failed',
        '',
        ' Tests     1 passed (1)',
      ].join('\n'),
    )
  })

  it('counts the snapshots of every run together', () => {
    expect(
      stripVTControlCharacters(
        formatRunsSummary(
          [
            report('iphone', { snapshots: [snapshot('written'), snapshot('failed')] }),
            report('ipad', { snapshots: [snapshot('written')] }),
          ],
          Duration.seconds(75),
          false,
        ),
      )
        .split('\n')
        .filter(line => line.startsWith(' Snapshots')),
    ).toStrictEqual([' Snapshots 1 failed | 2 written'])
  })
})
