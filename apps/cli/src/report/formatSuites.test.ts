import { stripVTControlCharacters } from 'node:util'
import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import formatSuites from './formatSuites'

const test = (identifier: string, status: TestResult['status'], millis: number) =>
  TestResult.make({
    id: TestId.fromIdentifier('SampleTests', identifier),
    status,
    duration: Duration.millis(millis),
    issues:
      status === 'failed' ? [Issue.make({ message: 'XCTAssertTrue failed', location: null })] : [],
    failedAttempts: 0,
    attachments: [],
  })

describe(formatSuites, () => {
  it('writes a line per suite in the order it finished, with its failed and slow tests under it', () => {
    expect(
      stripVTControlCharacters(
        formatSuites(
          RunReport.make({
            name: 'sample · mac',
            scheme: 'Sample',
            destination: 'macOS',
            slowTestThreshold: Duration.millis(300),
            ending: 'tested',
            buildDuration: Duration.seconds(10),
            testDuration: Duration.seconds(2),
            tests: [
              test('ArithmeticTests/testAdds()', 'passed', 5),
              test('Addition/Nested/addsNegative()', 'skipped', 0),
              test('ArithmeticTests/testTakesTime()', 'passed', 1200),
              test('ArithmeticTests/testFails()', 'failed', 20),
              test('ArithmeticTests/testKnownBug()', 'expectedFailure', 4),
            ],
            errors: [],
            snapshots: [],
            coverage: null,
            passesWithNoTests: false,
            retries: 0,
            iteration: null,
            log: '/caches/sample-mac/test.log',
          }),
        ),
      ),
    ).toBe(
      [
        ' × |sample · mac| SampleTests/ArithmeticTests (4 tests | 1 failed) 1.23s',
        '   ✓ testTakesTime() 1.20s',
        '   × testFails() 20ms',
        ' ↓ |sample · mac| SampleTests/Addition/Nested (1 test) 0ms',
      ].join('\n'),
    )
  })
})
