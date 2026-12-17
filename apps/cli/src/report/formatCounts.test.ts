import { stripVTControlCharacters } from 'node:util'
import { describe, expect, it } from '@effect/vitest'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import formatCounts from './formatCounts'

const test = (name: string, status: TestResult['status']) =>
  TestResult.make({
    id: TestId.fromIdentifier('SampleTests', `ArithmeticTests/${name}`),
    status,
    duration: Duration.millis(5),
    issues:
      status === 'failed' ? [Issue.make({ message: 'XCTAssertTrue failed', location: null })] : [],
    failedAttempts: 0,
    attachments: [],
  })

describe(formatCounts, () => {
  it.each([
    { tests: [test('a()', 'failed'), test('b()', 'failed')], counts: '2 failed (2)' },
    { tests: [test('a()', 'failed'), test('b()', 'passed')], counts: '1 failed | 1 passed (2)' },
    { tests: [test('a()', 'skipped')], counts: '1 skipped (1)' },
    { tests: [], counts: '0 passed (0)' },
  ])('writes $counts, leaving out the zero counts as vitest does', ({ tests, counts }) => {
    expect(stripVTControlCharacters(formatCounts(tests))).toBe(counts)
  })
})
