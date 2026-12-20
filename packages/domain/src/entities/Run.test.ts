import { describe, expect, it } from '@effect/vitest'
import * as Duration from 'effect/Duration'
import RunFinished from '#domain/events/RunFinished'
import TestAttempted from '#domain/events/TestAttempted'
import Issue from '#domain/value-objects/Issue'
import TestAttempt from '#domain/value-objects/TestAttempt'
import TestId from '#domain/value-objects/TestId'
import Run from './Run'
import RunReport from './RunReport'
import TestResult from './TestResult'

const attempt = (identifier: string, status: 'passed' | 'failed') =>
  TestAttempt.make({
    id: TestId.fromIdentifier('SampleTests', identifier),
    status,
    duration: Duration.millis(5),
  })
const started = Run.make({
  name: 'unit · iphone',
  scheme: 'Sample',
  destination: 'iPhone 18 Pro, iOS 27.3',
  slowTestThreshold: Duration.millis(300),
  passesWithNoTests: false,
  retries: 0,
  iteration: null,
  attempts: [],
})
const adds = attempt('ArithmeticTests/testAdds()', 'passed')
const subtractsFails = attempt('ArithmeticTests/testSubtracts()', 'failed')
const subtractsPasses = attempt('ArithmeticTests/testSubtracts()', 'passed')

describe(Run, () => {
  it('records a finished attempt and tells that it finished', () => {
    const { run, events } = started.recordAttempt(adds)

    expect(run.attempts).toStrictEqual([adds])
    expect(events).toStrictEqual([TestAttempted.make({ run: 'unit · iphone', attempt: adds })])
  })

  it('keeps the last attempt of a test attempted again in its place, so it counts once', () => {
    const { run, events } = started
      .recordAttempt(subtractsFails)
      .run.recordAttempt(adds)
      .run.recordAttempt(subtractsPasses)

    expect(run.attempts).toStrictEqual([subtractsPasses, adds])
    expect(events).toStrictEqual([
      TestAttempted.make({ run: 'unit · iphone', attempt: subtractsPasses }),
    ])
  })

  it('leaves the run it was called on as it was', () => {
    started.recordAttempt(adds)

    expect(started.attempts).toStrictEqual([])
  })

  it('finishes into a report of the results the finished run gives, not of its attempts', () => {
    const failed = TestResult.make({
      id: TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testSubtracts()'),
      status: 'failed',
      duration: Duration.millis(5),
      issues: [
        Issue.make({
          message: 'XCTAssertEqual failed: ("3") is not equal to ("4")',
          location: null,
        }),
      ],
      failedAttempts: 0,
      attachments: [],
    })
    const end = {
      ending: 'tested',
      buildDuration: Duration.seconds(20),
      testDuration: Duration.seconds(3),
      tests: [failed],
      errors: [],
      snapshots: [],
      coverage: null,
      log: '/work/test.log',
    } as const

    const { report, events } = started.recordAttempt(subtractsPasses).run.finish(end)

    expect(report).toStrictEqual(
      RunReport.make({
        name: 'unit · iphone',
        scheme: 'Sample',
        destination: 'iPhone 18 Pro, iOS 27.3',
        slowTestThreshold: Duration.millis(300),
        passesWithNoTests: false,
        retries: 0,
        iteration: null,
        ...end,
      }),
    )
    expect(events).toStrictEqual([RunFinished.make({ report })])
    expect(report.outcome).toBe('failed')
  })
})
