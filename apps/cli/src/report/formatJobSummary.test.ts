import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import formatJobSummary from './formatJobSummary'

const WORKSPACE = '/home/runner/work/app/app'
const LINKS = { repository: 'isnifer/app', commit: 'abc123', workspace: WORKSPACE }
const run = {
  name: 'unit · mac',
  scheme: 'Sample',
  destination: 'platform=macOS',
  slowTestThreshold: Duration.millis(300),
  log: '/Users/runner/Library/Caches/xct/Sample-0a1b2c3d/unit-mac/test.log',
  ending: 'tested',
  buildDuration: Duration.millis(12_400),
  testDuration: Duration.millis(850),
  tests: [],
  errors: [],
  snapshots: [],
  coverage: null,
  passesWithNoTests: false,
  retries: 2,
  iteration: null,
} as const
const test = (identifier: string, fields: Partial<Omit<TestResult, 'id'>> = {}) =>
  TestResult.make({
    id: TestId.fromIdentifier('SampleTests', identifier),
    status: 'passed',
    duration: Duration.millis(5),
    issues: [],
    failedAttempts: 0,
    attachments: [],
    ...fields,
  })
const flaky = (identifier: string, failedAttempts: number, line: number) =>
  test(identifier, {
    failedAttempts,
    issues: [
      Issue.make({
        message: 'failed before it passed',
        location: SourceLocation.make({
          file: `${WORKSPACE}/Tests/SampleTests/FlakyTests.swift`,
          line,
          column: null,
        }),
      }),
    ],
  })

describe(formatJobSummary, () => {
  it('counts the runs and the tests as vitest counts test files and tests, a run cancelled by --bail in neither', () => {
    expect(
      formatJobSummary(
        [
          RunReport.make({
            ...run,
            tests: [
              test('ArithmeticTests/testAdds()'),
              test('ArithmeticTests/testKnownIssue()', { status: 'expectedFailure' }),
              test('ArithmeticTests/testSkips()', { status: 'skipped' }),
              test('ArithmeticTests/testFails()', {
                status: 'failed',
                issues: [Issue.make({ message: 'failed', location: null })],
              }),
            ],
          }),
          RunReport.make({
            ...run,
            name: 'unit · iphone',
            tests: [test('ArithmeticTests/testAdds()')],
          }),
          RunReport.make({ ...run, name: 'ui · iphone', ending: 'cancelled', log: null }),
        ],
        LINKS,
      ),
    ).toBe(
      [
        '## xct Test Report',
        '',
        '### Summary',
        '',
        '- **Test Files**: ❌ **1 failure** · ✅ **1 pass** · 2 total',
        '- **Test Results**: ❌ **1 failure** · ✅ **2 passes** · 🔵 **1 expected failure** · 4 total',
        '- **Other**: 1 skip · 1 total',
        '',
      ].join('\n'),
    )
  })

  it('lists the flaky tests of each run, those closest to their last retry first and in bold, linked to where they first failed', () => {
    expect(
      formatJobSummary(
        [
          RunReport.make({
            ...run,
            tests: [flaky('FlakyTests/testOnce()', 1, 7), flaky('FlakyTests/testTwice()', 2, 12)],
          }),
        ],
        LINKS,
      ).split('### Flaky Tests')[1],
    ).toBe(
      [
        '',
        '',
        'These tests passed only after one or more retries, indicating potential instability.',
        '',
        '##### `unit · mac` (2 flaky tests)',
        '',
        '- [`SampleTests > FlakyTests > testTwice()`](https://github.com/isnifer/app/blob/abc123/Tests/SampleTests/FlakyTests.swift#L12) (**passed on retry 2 out of 2**)',
        '- [`SampleTests > FlakyTests > testOnce()`](https://github.com/isnifer/app/blob/abc123/Tests/SampleTests/FlakyTests.swift#L7) (passed on retry 1 out of 2)',
        '',
      ].join('\n'),
    )
  })

  it('names a flaky test without a link when it does not know the repository', () => {
    expect(
      formatJobSummary(
        [RunReport.make({ ...run, tests: [flaky('FlakyTests/testOnce()', 1, 7)] })],
        null,
      )
        .split('\n')
        .find(line => line.startsWith('- `')),
    ).toBe('- `SampleTests > FlakyTests > testOnce()` (passed on retry 1 out of 2)')
  })
})
