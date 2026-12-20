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
  iteration: null,
} as const
const SNAPSHOT_MISMATCH = 'Snapshot "testGreets.1" does not match reference.'
const passed = TestResult.make({
  id: TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testAdds()'),
  status: 'passed',
  duration: Duration.millis(5),
  issues: [],
  failedAttempts: 0,
  attachments: [],
})

describe(formatJsonReport, () => {
  it('writes each run with its tests, their issues where they failed with the hint xct has for them, and its errors, in seconds', () => {
    expect(
      JSON.parse(
        formatJsonReport([
          RunReport.make({
            ...run,
            tests: [
              passed,
              TestResult.make({
                id: TestId.fromIdentifier('SnapshotsTests', 'Greeting/Nested/testGreets()'),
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
                failedAttempts: 0,
                attachments: ['/tmp/attachments/failure.png'],
              }),
            ],
            errors: [Issue.make({ message: 'The test runner crashed', location: null })],
          }),
        ]),
      ),
    ).toStrictEqual({
      success: false,
      runs: [
        {
          name: 'unit · mac',
          scheme: 'Sample',
          destination: 'platform=macOS',
          iteration: null,
          outcome: 'failed',
          buildDuration: 12.4,
          testDuration: 0.85,
          tests: [
            {
              id: 'SampleTests/ArithmeticTests/testAdds()',
              target: 'SampleTests',
              suite: 'ArithmeticTests',
              name: 'testAdds()',
              status: 'passed',
              duration: 0.005,
              failedAttempts: 0,
              issues: [],
              attachments: [],
            },
            {
              id: 'SnapshotsTests/Greeting/Nested/testGreets()',
              target: 'SnapshotsTests',
              suite: 'Greeting/Nested',
              name: 'testGreets()',
              status: 'failed',
              duration: 0.02,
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
          ],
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
      ],
    })
  })

  it('writes the snapshots, the coverage and the iteration of a run that passed, and success when every run passed', () => {
    const document = JSON.parse(
      formatJsonReport([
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
      ]),
    )

    expect([
      document.success,
      document.runs[0].iteration,
      document.runs[0].snapshots,
      document.runs[0].coverage,
    ]).toStrictEqual([
      true,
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

  it('does not call it a success when a run did not pass without a failed test', () => {
    expect(
      JSON.parse(
        formatJsonReport([RunReport.make({ ...run, tests: [passed] }), RunReport.make(run)]),
      ).success,
    ).toBe(false)
  })
})
