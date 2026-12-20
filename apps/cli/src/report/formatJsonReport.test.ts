import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import LineCoverage from '@xct/domain/value-objects/LineCoverage'
import Snapshot from '@xct/domain/value-objects/Snapshot'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TargetCoverage from '@xct/domain/value-objects/TargetCoverage'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import formatJsonReport from './formatJsonReport'

const STARTED = 1_766_000_000_000
const LOG = '/Users/me/Library/Caches/xct/Sample-0a1b2c3d/unit-mac/test.log'
const run = {
  name: 'unit · mac',
  scheme: 'Sample',
  destination: 'platform=macOS',
  slowTestThreshold: Duration.millis(300),
  log: LOG,
  ending: 'tested',
  buildDuration: Duration.millis(12_400),
  testDuration: Duration.millis(850),
  tests: [],
  errors: [],
  snapshots: [],
  coverage: null,
  passesWithNoTests: false,
  retries: 0,
  iteration: null,
} as const
const SNAPSHOT_MISMATCH = 'Snapshot "testGreets.1" does not match reference.'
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
const documentOf = (reports: ReadonlyArray<RunReport>) =>
  JSON.parse(formatJsonReport(reports, STARTED))

describe(formatJsonReport, () => {
  it('writes a run as vitest writes a test file, each test with its ancestor titles and failure messages, durations in milliseconds', () => {
    expect(
      documentOf([
        RunReport.make({
          ...run,
          tests: [
            test('ArithmeticTests/testAdds()'),
            test('Greeting/Nested/testGreets()', {
              status: 'failed',
              duration: Duration.millis(20),
              issues: [
                Issue.make({
                  message: SNAPSHOT_MISMATCH,
                  location: SourceLocation.make({
                    file: '/work/Tests/GreetingTests.swift',
                    line: 9,
                    column: 5,
                  }),
                }),
              ],
              attachments: ['/tmp/attachments/failure.png'],
            }),
          ],
          errors: [Issue.make({ message: 'The test runner crashed', location: null })],
        }),
      ]),
    ).toStrictEqual({
      numTotalTestSuites: 5,
      numPassedTestSuites: 1,
      numFailedTestSuites: 4,
      numPendingTestSuites: 0,
      numTotalTests: 2,
      numPassedTests: 1,
      numFailedTests: 1,
      numPendingTests: 0,
      numTodoTests: 0,
      startTime: STARTED,
      success: false,
      testResults: [
        {
          assertionResults: [
            {
              ancestorTitles: ['SampleTests', 'ArithmeticTests'],
              fullName: 'SampleTests ArithmeticTests testAdds()',
              status: 'passed',
              title: 'testAdds()',
              duration: 5,
              failureMessages: [],
              meta: {
                id: 'SampleTests/ArithmeticTests/testAdds()',
                failedAttempts: 0,
                issues: [],
                attachments: [],
              },
            },
            {
              ancestorTitles: ['SampleTests', 'Greeting', 'Nested'],
              fullName: 'SampleTests Greeting Nested testGreets()',
              status: 'failed',
              title: 'testGreets()',
              duration: 20,
              failureMessages: [SNAPSHOT_MISMATCH],
              meta: {
                id: 'SampleTests/Greeting/Nested/testGreets()',
                failedAttempts: 0,
                issues: [
                  {
                    message: SNAPSHOT_MISMATCH,
                    file: '/work/Tests/GreetingTests.swift',
                    line: 9,
                    column: 5,
                    hint: 'If the change is intended, run xct -u to rewrite the reference; otherwise fix the code the snapshot shows.',
                  },
                ],
                attachments: ['/tmp/attachments/failure.png'],
              },
            },
          ],
          status: 'failed',
          message: 'The test runner crashed',
          name: 'unit · mac',
          meta: {
            scheme: 'Sample',
            destination: 'platform=macOS',
            iteration: null,
            outcome: 'failed',
            buildDuration: 12_400,
            testDuration: 850,
            errors: [
              {
                message: 'The test runner crashed',
                file: null,
                line: null,
                column: null,
                hint: null,
              },
            ],
            snapshots: [],
            coverage: null,
            logPath: LOG,
          },
        },
      ],
    })
  })

  it('counts a test that failed as it said it would as passed and a skipped one as pending, as vitest does', () => {
    const document = documentOf([
      RunReport.make({
        ...run,
        tests: [
          test('ArithmeticTests/testKnownIssue()', { status: 'expectedFailure' }),
          test('ArithmeticTests/testSkips()', { status: 'skipped' }),
          test('ArithmeticTests/testFlaky()', {
            failedAttempts: 1,
            issues: [Issue.make({ message: 'failed once', location: null })],
          }),
        ],
      }),
    ])

    expect([
      document.numPassedTests,
      document.numPendingTests,
      document.success,
      document.testResults[0].assertionResults.map(
        (result: { status: string; failureMessages: ReadonlyArray<string> }) => [
          result.status,
          result.failureMessages,
        ],
      ),
    ]).toStrictEqual([
      2,
      1,
      true,
      [
        ['passed', []],
        ['skipped', []],
        ['passed', []],
      ],
    ])
  })

  it('keeps the snapshots, the coverage and the iteration of a run in its meta', () => {
    const passed = test('ArithmeticTests/testAdds()')
    const { meta } = documentOf([
      RunReport.make({
        ...run,
        iteration: 2,
        tests: [passed],
        snapshots: [
          Snapshot.make({
            test: passed.id,
            change: 'written',
            file: '/work/__Snapshots__/testAdds.1.txt',
          }),
        ],
        coverage: LineCoverage.make({
          targets: [TargetCoverage.make({ name: 'Sample', coveredLines: 3, executableLines: 4 })],
          threshold: { lines: 70, checked: true },
        }),
      }),
    ]).testResults[0]

    expect([meta.iteration, meta.snapshots, meta.coverage]).toStrictEqual([
      2,
      [
        {
          test: 'SampleTests/ArithmeticTests/testAdds()',
          change: 'written',
          file: '/work/__Snapshots__/testAdds.1.txt',
        },
      ],
      {
        targets: [{ name: 'Sample', coveredLines: 3, executableLines: 4 }],
        threshold: { lines: 70, checked: true },
      },
    ])
  })

  it('calls a run --bail cancelled before any test failed passed, and one with no test failed, as vitest fails a file with none', () => {
    expect(
      documentOf([
        RunReport.make({ ...run, ending: 'cancelled', log: null }),
        RunReport.make(run),
      ]).testResults.map((result: { status: string }) => result.status),
    ).toStrictEqual(['passed', 'failed'])
  })
})
