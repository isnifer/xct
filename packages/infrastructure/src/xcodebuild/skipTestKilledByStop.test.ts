import { describe, expect, it } from '@effect/vitest'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import skipTestKilledByStop from './skipTestKilledByStop'

const failedWith = (...messages: ReadonlyArray<string>) =>
  TestResult.make({
    id: TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testTakesTime()'),
    status: 'failed',
    duration: Duration.seconds(2),
    issues: messages.map(message => Issue.make({ message, location: null })),
    failedAttempts: 0,
    attachments: [],
  })

describe(skipTestKilledByStop, () => {
  it.each([
    'Test crashed with signal int.',
    'Test crashed with signal kill.',
    'Testing was canceled',
  ])('skips a test whose only failure is the stop: %s', stopped => {
    expect(skipTestKilledByStop(failedWith(stopped))).toMatchObject({
      status: 'skipped',
      issues: [],
    })
  })

  it('keeps a test that also failed on its own', () => {
    const failed = failedWith('XCTAssertEqual failed', 'Test crashed with signal int.')

    expect(skipTestKilledByStop(failed)).toBe(failed)
  })
})
