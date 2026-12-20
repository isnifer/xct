import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import formatJunitReport from './formatJunitReport'

const WRITTEN = { timestamp: '2026-12-20T12:00:00.000Z', hostname: 'build-mac' }
const run = {
  name: 'unit · mac',
  scheme: 'Sample',
  destination: 'platform=macOS',
  slowTestThreshold: Duration.millis(300),
  log: '/Users/me/Library/Caches/xct/Sample-0a1b2c3d/unit-mac/test.log',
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

describe(formatJunitReport, () => {
  it('writes a testsuite per run sorted by name, a testcase per test with its failures or skipped, and a testcase of the run with a failure per error', () => {
    expect(
      formatJunitReport(
        [
          RunReport.make({
            ...run,
            tests: [
              test('ArithmeticTests/testAdds()'),
              test('ArithmeticTests/testKnownIssue()', { status: 'expectedFailure' }),
              test('ArithmeticTests/testSkips()', { status: 'skipped' }),
              test('Addition/Nested/failsOnPurpose()', {
                status: 'failed',
                duration: Duration.millis(386),
                issues: [
                  Issue.make({
                    message: 'Expectation failed: Sample.add(1, 1) == 3\nSample.add(1, 1) → 2',
                    location: SourceLocation.make({
                      file: '/work/Tests/SampleTests/SwiftTestingTests.swift',
                      line: 8,
                      column: 5,
                    }),
                  }),
                ],
              }),
            ],
            errors: [Issue.make({ message: 'xcodebuild ended with 65', location: null })],
          }),
          RunReport.make({
            ...run,
            name: 'unit · iphone',
            ending: 'buildFailed',
            testDuration: Duration.zero,
            errors: [
              Issue.make({
                message: 'cannot find type <Foo> in \'scope\' & "more"',
                location: SourceLocation.make({
                  file: '/work/Sources/Foo.swift',
                  line: 3,
                  column: null,
                }),
              }),
            ],
          }),
        ],
        WRITTEN,
      ),
    ).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8" ?>',
        '<testsuites name="xct tests" tests="6" failures="3" errors="0" time="0.85">',
        '    <testsuite name="unit · iphone" timestamp="2026-12-20T12:00:00.000Z" hostname="build-mac" tests="1" failures="1" errors="0" skipped="0" time="0">',
        '        <testcase classname="unit · iphone" name="unit · iphone" time="0">',
        '            <failure message="cannot find type &lt;Foo&gt; in &apos;scope&apos; &amp; &quot;more&quot;">',
        'cannot find type &lt;Foo&gt; in &apos;scope&apos; &amp; &quot;more&quot;',
        '/work/Sources/Foo.swift:3',
        '            </failure>',
        '        </testcase>',
        '    </testsuite>',
        '    <testsuite name="unit · mac" timestamp="2026-12-20T12:00:00.000Z" hostname="build-mac" tests="5" failures="2" errors="0" skipped="1" time="0.85">',
        '        <testcase classname="unit · mac" name="SampleTests &gt; ArithmeticTests &gt; testAdds()" time="0.005">',
        '        </testcase>',
        '        <testcase classname="unit · mac" name="SampleTests &gt; ArithmeticTests &gt; testKnownIssue()" time="0.005">',
        '        </testcase>',
        '        <testcase classname="unit · mac" name="SampleTests &gt; ArithmeticTests &gt; testSkips()" time="0.005">',
        '            <skipped/>',
        '        </testcase>',
        '        <testcase classname="unit · mac" name="SampleTests &gt; Addition &gt; Nested &gt; failsOnPurpose()" time="0.386">',
        '            <failure message="Expectation failed: Sample.add(1, 1) == 3',
        'Sample.add(1, 1) → 2">',
        'Expectation failed: Sample.add(1, 1) == 3',
        'Sample.add(1, 1) → 2',
        '/work/Tests/SampleTests/SwiftTestingTests.swift:8:5',
        '            </failure>',
        '        </testcase>',
        '        <testcase classname="unit · mac" name="unit · mac" time="0">',
        '            <failure message="xcodebuild ended with 65">',
        'xcodebuild ended with 65',
        '            </failure>',
        '        </testcase>',
        '    </testsuite>',
        '</testsuites>',
      ].join('\n'),
    )
  })

  it('writes the hint xct has for a failure, and drops escape sequences and what XML does not allow, as vitest does', () => {
    expect(
      formatJunitReport(
        [
          RunReport.make({
            ...run,
            tests: [
              test('ArithmeticTests/testTimesOut()', {
                status: 'failed',
                issues: [
                  Issue.make({
                    message: '\u001B[31mTest exceeded execution time allowance\u0007\u001B[0m',
                    location: null,
                  }),
                ],
              }),
            ],
          }),
        ],
        WRITTEN,
      )
        .split('\n')
        .slice(4, 7),
    ).toStrictEqual([
      '            <failure message="Test exceeded execution time allowance">',
      'Test exceeded execution time allowance',
      'hint: The test ran longer than its execution time allowance. Make it faster, or raise the allowance in the test plan or with &quot;-default-test-execution-time-allowance&quot;, &quot;&lt;seconds&gt;&quot; in the run&apos;s xcodebuildArgs.',
    ])
  })
})
