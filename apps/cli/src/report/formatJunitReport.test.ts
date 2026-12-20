import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import formatJunitReport from './formatJunitReport'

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
  it('writes a testsuite per run, a testcase per test with its failures or skipped, and a testcase per error of the run', () => {
    expect(
      formatJunitReport([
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
                Issue.make({ message: 'second', location: null }),
              ],
            }),
          ],
          errors: [Issue.make({ message: 'The test runner exited with code 9', location: null })],
        }),
        RunReport.make({
          ...run,
          name: 'unit · iphone',
          ending: 'buildFailed',
          testDuration: Duration.zero,
          errors: [
            Issue.make({
              message: 'cannot find type <Foo> in "scope" & more',
              location: SourceLocation.make({
                file: '/work/Sources/Foo.swift',
                line: 3,
                column: null,
              }),
            }),
          ],
        }),
      ]),
    ).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<testsuites name="xct" tests="4" failures="1" errors="2" skipped="1" time="0.850">',
        '  <testsuite name="unit · mac" tests="4" failures="1" errors="1" skipped="1" time="0.850">',
        '    <testcase classname="SampleTests.ArithmeticTests" name="testAdds()" time="0.005"/>',
        '    <testcase classname="SampleTests.ArithmeticTests" name="testKnownIssue()" time="0.005"/>',
        '    <testcase classname="SampleTests.ArithmeticTests" name="testSkips()" time="0.005">',
        '      <skipped/>',
        '    </testcase>',
        '    <testcase classname="SampleTests.Addition/Nested" name="failsOnPurpose()" time="0.386">',
        '      <failure message="Expectation failed: Sample.add(1, 1) == 3">Expectation failed: Sample.add(1, 1) == 3',
        'Sample.add(1, 1) → 2',
        '/work/Tests/SampleTests/SwiftTestingTests.swift:8:5</failure>',
        '      <failure message="second">second</failure>',
        '    </testcase>',
        '    <testcase classname="unit · mac" name="Sample" time="0.000">',
        `      <error message="The test runner exited with code 9">The test runner exited with code 9`,
        `hint: XCTest restarted the test runner, and the failure may show on a test other than the one that ran: the log shows the last test that started. In a Swift Testing UI test, wait with await, never block the main actor for 30 s or more (sleep, a synchronous wait), and end the app in a TestScoping trait as the test ends, not in the suite's deinit.</error>`,
        '    </testcase>',
        '  </testsuite>',
        '  <testsuite name="unit · iphone" tests="0" failures="0" errors="1" skipped="0" time="0.000">',
        '    <testcase classname="unit · iphone" name="Sample" time="0.000">',
        '      <error message="cannot find type &lt;Foo&gt; in &quot;scope&quot; &amp; more">cannot find type &lt;Foo&gt; in &quot;scope&quot; &amp; more',
        '/work/Sources/Foo.swift:3</error>',
        '    </testcase>',
        '  </testsuite>',
        '</testsuites>',
      ].join('\n'),
    )
  })

  it('names the testcase of a Swift Testing function outside any suite by its target alone', () => {
    expect(
      formatJunitReport([RunReport.make({ ...run, tests: [test('topLevel()')] })]).split('\n')[3],
    ).toBe('    <testcase classname="SampleTests" name="topLevel()" time="0.005"/>')
  })
})
