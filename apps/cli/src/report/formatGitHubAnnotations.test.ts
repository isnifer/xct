import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import formatGitHubAnnotations from './formatGitHubAnnotations'

const WORKSPACE = '/home/runner/work/app/app'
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
  retries: 0,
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

describe(formatGitHubAnnotations, () => {
  it('writes each failure of a failed test with its path inside the workspace, titled with the run and the test, and leaves passed and flaky tests out', () => {
    expect(
      formatGitHubAnnotations(
        [
          RunReport.make({
            ...run,
            tests: [
              test('ArithmeticTests/testAdds()'),
              test('ArithmeticTests/testFlaky()', {
                failedAttempts: 1,
                issues: [Issue.make({ message: 'failed once', location: null })],
              }),
              test('Addition/Nested/failsOnPurpose()', {
                status: 'failed',
                issues: [
                  Issue.make({
                    message: 'Expectation failed: Sample.add(1, 1) == 3',
                    location: SourceLocation.make({
                      file: `${WORKSPACE}/Tests/SampleTests/SwiftTestingTests.swift`,
                      line: 8,
                      column: 5,
                    }),
                  }),
                  Issue.make({
                    message: 'outside',
                    location: SourceLocation.make({
                      file: '/elsewhere/Shared.swift',
                      line: 2,
                      column: null,
                    }),
                  }),
                ],
              }),
            ],
          }),
        ],
        WORKSPACE,
      ),
    ).toStrictEqual([
      '::error file=Tests/SampleTests/SwiftTestingTests.swift,line=8,col=5,title=[unit · mac] SampleTests > Addition > Nested > failsOnPurpose()::Expectation failed: Sample.add(1, 1) == 3',
      '::error file=/elsewhere/Shared.swift,line=2,title=[unit · mac] SampleTests > Addition > Nested > failsOnPurpose()::outside',
    ])
  })

  it('escapes the properties and the message as GitHub requires, drops escape sequences and appends the hint xct has', () => {
    expect(
      formatGitHubAnnotations(
        [
          RunReport.make({
            ...run,
            name: 'unit, 100% · mac',
            tests: [
              test('ArithmeticTests/testTimesOut()', {
                status: 'failed',
                issues: [
                  Issue.make({
                    message:
                      '\u001B[31mTest exceeded execution time allowance\u001B[0m\r\n100%: done',
                    location: SourceLocation.make({
                      file: `${WORKSPACE}/Tests/a,b:c.swift`,
                      line: 3,
                      column: null,
                    }),
                  }),
                ],
              }),
            ],
          }),
        ],
        WORKSPACE,
      ),
    ).toStrictEqual([
      '::error file=Tests/a%2Cb%3Ac.swift,line=3,title=[unit%2C 100%25 · mac] SampleTests > ArithmeticTests > testTimesOut()::Test exceeded execution time allowance%0D%0A100%25: done%0A%0Ahint: The test ran longer than its execution time allowance. Make it faster, or raise the allowance in the test plan or with "-default-test-execution-time-allowance", "<seconds>" in the run\'s xcodebuildArgs.',
    ])
  })

  it('writes each error no test owns, titled with its run, with no file when it has no place', () => {
    expect(
      formatGitHubAnnotations(
        [
          RunReport.make({
            ...run,
            ending: 'buildFailed',
            errors: [Issue.make({ message: 'xcodebuild ended with 65', location: null })],
          }),
        ],
        null,
      ),
    ).toStrictEqual(['::error title=[unit · mac]::xcodebuild ended with 65'])
  })
})
