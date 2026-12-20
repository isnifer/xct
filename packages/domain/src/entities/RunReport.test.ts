import { describe, expect, it } from '@effect/vitest'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as SchemaIssue from 'effect/SchemaIssue'
import Issue from '#domain/value-objects/Issue'
import LineCoverage from '#domain/value-objects/LineCoverage'
import TargetCoverage from '#domain/value-objects/TargetCoverage'
import TestId from '#domain/value-objects/TestId'
import type TestStatus from '#domain/value-objects/TestStatus'
import RunReport from './RunReport'
import TestResult from './TestResult'

const issue = Issue.make({
  message: 'XCTAssertEqual failed: ("3") is not equal to ("4")',
  location: null,
})
const result = (identifier: string, status: TestStatus) =>
  TestResult.make({
    id: TestId.fromIdentifier('SampleTests', identifier),
    status,
    duration: Duration.millis(5),
    issues: status === 'failed' ? [issue] : [],
    failedAttempts: 0,
    attachments: [],
  })
const passed = result('ArithmeticTests/testAdds()', 'passed')
const failed = result('ArithmeticTests/testSubtracts()', 'failed')
const skipped = result('ArithmeticTests/testSkips()', 'skipped')
const failedAsExpected = result('ArithmeticTests/testKnownBug()', 'expectedFailure')
const coverageOf = (coveredLines: number, threshold: LineCoverage['threshold']) =>
  LineCoverage.make({
    targets: [TargetCoverage.make({ name: 'Sample', coveredLines, executableLines: 4 })],
    threshold,
  })
const report = {
  name: 'unit · iphone',
  scheme: 'Sample',
  destination: 'iPhone 18 Pro, iOS 27.3',
  slowTestThreshold: Duration.millis(300),
  buildDuration: Duration.seconds(20),
  testDuration: Duration.seconds(3),
  iteration: null,
  retries: 0,
  snapshots: [],
  coverage: null,
  log: '/work/test.log',
}

describe(RunReport, () => {
  it.each([
    {
      run: { ending: 'tested', tests: [passed, skipped], errors: [], passesWithNoTests: false },
      outcome: 'passed',
      case: 'every test passed or was skipped',
    },
    {
      run: {
        ending: 'tested',
        tests: [passed, failedAsExpected],
        errors: [],
        passesWithNoTests: false,
      },
      outcome: 'passed',
      case: 'a test failed as expected',
    },
    {
      run: { ending: 'tested', tests: [passed, failed], errors: [], passesWithNoTests: false },
      outcome: 'failed',
      case: 'a test failed',
    },
    {
      run: { ending: 'tested', tests: [passed], errors: [issue], passesWithNoTests: false },
      outcome: 'failed',
      case: 'its tests passed, but the test runner crashed',
    },
    {
      run: { ending: 'tested', tests: [], errors: [], passesWithNoTests: false },
      outcome: 'noTests',
      case: 'no test ran',
    },
    {
      run: { ending: 'tested', tests: [], errors: [], passesWithNoTests: true },
      outcome: 'passed',
      case: 'no test ran in a run that allows it',
    },
    {
      run: { ending: 'buildFailed', tests: [], errors: [issue], passesWithNoTests: false },
      outcome: 'buildFailed',
      case: 'its build failed',
    },
    {
      run: { ending: 'cancelled', tests: [passed, failed], errors: [], passesWithNoTests: false },
      outcome: 'failed',
      case: '--bail cancelled it after a test failed',
    },
    {
      run: { ending: 'cancelled', tests: [passed], errors: [], passesWithNoTests: false },
      outcome: 'cancelled',
      case: '--bail cancelled it before any test failed',
    },
    {
      run: { ending: 'interrupted', tests: [failed], errors: [], passesWithNoTests: false },
      outcome: 'interrupted',
      case: 'it was interrupted after a test failed',
    },
    {
      run: {
        ending: 'tested',
        tests: [passed],
        errors: [],
        passesWithNoTests: false,
        coverage: coverageOf(3, { lines: 80, checked: true }),
      },
      outcome: 'failed',
      case: 'its tests passed, but it covered fewer lines than its threshold',
    },
    {
      run: {
        ending: 'tested',
        tests: [passed],
        errors: [],
        passesWithNoTests: false,
        coverage: coverageOf(3, { lines: 75, checked: true }),
      },
      outcome: 'passed',
      case: 'it covered as many lines as its threshold',
    },
    {
      run: {
        ending: 'tested',
        tests: [passed],
        errors: [],
        passesWithNoTests: false,
        coverage: coverageOf(3, { lines: 80, checked: false }),
      },
      outcome: 'passed',
      case: 'it covered fewer lines than a threshold it did not check',
    },
  ] as const)('ends $outcome when $case', ({ run, outcome }) => {
    expect(RunReport.make({ ...report, ...run }).outcome).toBe(outcome)
  })

  it('counts its tests by status', () => {
    const run = RunReport.make({
      ...report,
      ending: 'tested',
      tests: [
        passed,
        failed,
        failedAsExpected,
        skipped,
        result('ArithmeticTests/testMultiplies()', 'passed'),
      ],
      errors: [],
      passesWithNoTests: false,
    })

    expect([
      run.count('passed'),
      run.count('failed'),
      run.count('expectedFailure'),
      run.count('skipped'),
    ]).toStrictEqual([2, 1, 1, 1])
  })

  it('counts as slow only a passing test that took longer than the threshold', () => {
    const run = RunReport.make({
      ...report,
      ending: 'tested',
      tests: [],
      errors: [],
      passesWithNoTests: false,
    })
    const took = (status: TestStatus, millis: number) =>
      TestResult.make({
        ...result('ArithmeticTests/testTakesTime()', status),
        duration: Duration.millis(millis),
      })

    expect([
      run.isSlow(took('passed', 301)),
      run.isSlow(took('passed', 300)),
      run.isSlow(took('failed', 900)),
    ]).toStrictEqual([true, false, false])
  })

  it.effect.each([
    { run: { ending: 'buildFailed', tests: [], errors: [] }, refusal: 'a failed build says why' },
    {
      run: { ending: 'buildFailed', tests: [passed], errors: [issue] },
      refusal: 'a run whose build failed ran no tests',
    },
    {
      run: { ending: 'tested', tests: [], errors: [], log: null },
      refusal: 'only a run cancelled before it started has no log',
    },
    {
      run: { ending: 'cancelled', tests: [passed], errors: [], log: null },
      refusal: 'only a run cancelled before it started has no log',
    },
  ] as const)(
    'refuses $run.ending with $run.tests.length tests and $run.errors.length errors: $refusal',
    ({ run, refusal }) =>
      Effect.gen(function* () {
        const failure = yield* Effect.flip(
          RunReport.makeEffect({ ...report, ...run, passesWithNoTests: false }),
        )

        expect(SchemaIssue.makeFormatterDefault()(failure)).toBe(refusal)
      }),
  )
})
