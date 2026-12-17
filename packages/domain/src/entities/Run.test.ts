import { describe, expect, it } from '@effect/vitest'
import * as Duration from 'effect/Duration'
import RunFinished from '#domain/events/RunFinished'
import TestFinished from '#domain/events/TestFinished'
import Issue from '#domain/value-objects/Issue'
import TestId from '#domain/value-objects/TestId'
import Run from './Run'
import RunReport from './RunReport'
import TestResult from './TestResult'

const issue = Issue.make({
  message: 'XCTAssertEqual failed: ("3") is not equal to ("4")',
  location: null,
})
const attempt = (identifier: string, status: 'passed' | 'failed') =>
  TestResult.make({
    id: TestId.fromIdentifier('SampleTests', identifier),
    status,
    duration: Duration.millis(5),
    issues: status === 'failed' ? [issue] : [],
    failedAttempts: 0,
    attachments: [],
  })
const started = Run.make({
  name: 'unit · iphone',
  scheme: 'Sample',
  destination: 'iPhone 18 Pro, iOS 27.3',
  passesWithNoTests: false,
  iteration: null,
  tests: [],
})
const adds = attempt('ArithmeticTests/testAdds()', 'passed')
const subtractsFails = attempt('ArithmeticTests/testSubtracts()', 'failed')
const subtractsPasses = attempt('ArithmeticTests/testSubtracts()', 'passed')

describe(Run, () => {
  it('records a finished test and tells that it finished', () => {
    const { run, events } = started.recordTest(adds)

    expect(run.tests).toStrictEqual([adds])
    expect(events).toStrictEqual([TestFinished.make({ result: adds })])
  })

  it('keeps the last attempt of a retried test in its place, so it counts once', () => {
    const { run, events } = started
      .recordTest(subtractsFails)
      .run.recordTest(adds)
      .run.recordTest(subtractsPasses)

    expect(run.tests).toStrictEqual([subtractsPasses, adds])
    expect(events).toStrictEqual([TestFinished.make({ result: subtractsPasses })])
  })

  it('leaves the run it was called on as it was', () => {
    started.recordTest(adds)

    expect(started.tests).toStrictEqual([])
  })

  it('finishes into a report of everything it recorded and tells that it finished', () => {
    const { report, events } = started.recordTest(subtractsFails).run.finish({
      ending: 'tested',
      buildDuration: Duration.seconds(20),
      testDuration: Duration.seconds(3),
      errors: [],
    })

    expect(report).toStrictEqual(
      RunReport.make({
        name: 'unit · iphone',
        scheme: 'Sample',
        destination: 'iPhone 18 Pro, iOS 27.3',
        ending: 'tested',
        buildDuration: Duration.seconds(20),
        testDuration: Duration.seconds(3),
        tests: [subtractsFails],
        errors: [],
        passesWithNoTests: false,
        iteration: null,
      }),
    )
    expect(events).toStrictEqual([RunFinished.make({ report })])
    expect(report.outcome).toBe('failed')
  })
})
