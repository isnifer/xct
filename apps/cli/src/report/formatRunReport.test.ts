import { stripVTControlCharacters } from 'node:util'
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
import formatRunReport from './formatRunReport'

const DIRECTORY = '/work/Sample'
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
const twoAndTwo = Issue.make({
  message: 'XCTAssertEqual failed: ("4") is not equal to ("5") - two and two',
  location: SourceLocation.make({
    file: `${DIRECTORY}/Tests/SampleTests/ArithmeticTests.swift`,
    line: 7,
    column: null,
  }),
})
const textOf = (report: RunReport, minimal = false) =>
  stripVTControlCharacters(formatRunReport(report, DIRECTORY, minimal))

describe(formatRunReport, () => {
  it('writes the counts as vitest does, a test that failed as it said it would apart, and how long the build and the tests took', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          tests: [
            test('ArithmeticTests/testAdds()'),
            test('ArithmeticTests/testKnownIssue()', { status: 'expectedFailure' }),
            test('ArithmeticTests/testSkips()', { status: 'skipped' }),
          ],
        }),
      ),
    ).toBe(
      [
        '',
        '✓ unit · mac · Sample · platform=macOS',
        '',
        ' Tests     1 passed | 1 expected fail | 1 skipped (3)',
        ' Duration  13.25s (build 12.40s, tests 850ms)',
      ].join('\n'),
    )
  })

  it('writes the line coverage of all the measured targets and of each, as vitest writes its coverage report', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          tests: [test('ArithmeticTests/testAdds()')],
          coverage: LineCoverage.make({
            targets: [
              TargetCoverage.make({ name: 'Sample', coveredLines: 1, executableLines: 1 }),
              TargetCoverage.make({ name: 'SampleKit', coveredLines: 2, executableLines: 3 }),
              TargetCoverage.make({ name: 'Generated', coveredLines: 0, executableLines: 0 }),
            ],
            threshold: null,
          }),
        }),
      ),
    ).toBe(
      [
        '',
        '✓ unit · mac · Sample · platform=macOS',
        '',
        ' Tests     1 passed (1)',
        ' Duration  13.25s (build 12.40s, tests 850ms)',
        '',
        ' % Coverage report from xccov',
        '-------------|---------|-------',
        'Target       | % Lines | Lines',
        '-------------|---------|-------',
        'All targets  |      75 | 3/4',
        ' Sample      |     100 | 1/1',
        ' SampleKit   |   66.66 | 2/3',
        ' Generated   |     100 | 0/0',
        '-------------|---------|-------',
      ].join('\n'),
    )
  })

  it.each([
    {
      checked: true,
      says: 'ERROR: Coverage for lines (66.66%) does not meet the threshold of coverage.lines (90%)',
    },
    {
      checked: false,
      says: ' coverage.lines (90%) not checked: only some of the chosen tests ran',
    },
  ])(
    'says under the coverage report whether the run covered fewer lines than coverage.lines: checked $checked',
    ({ checked, says }) => {
      expect(
        textOf(
          RunReport.make({
            ...run,
            tests: [test('ArithmeticTests/testAdds()')],
            coverage: LineCoverage.make({
              targets: [
                TargetCoverage.make({ name: 'Sample', coveredLines: 2, executableLines: 3 }),
              ],
              threshold: { lines: 90, checked },
            }),
          }),
        )
          .split('\n')
          .slice(-2),
      ).toStrictEqual(['-------------|---------|-------', says])
    },
  )

  it.each([
    'Test exceeded execution time allowance of 60 seconds',
    'Error Domain=NSOSStatusErrorDomain Code=-34018',
    'Snapshot does not match reference.',
    'No reference was found on disk. New snapshot was not recorded because recording is disabled',
    'The test runner exited with code 0 before finishing running tests.',
    'Unable to find a device matching the provided destination specifier: { id:1 }',
  ])('writes a hint under a failure xct recognises: %s', message => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          tests: [test('ArithmeticTests/testAdds()', { status: 'failed', issues: [twoAndTwo] })],
          errors: [Issue.make({ message, location: null })],
        }),
      )
        .split('\n')
        .filter(line => line.startsWith('  hint: ')),
    ).toHaveLength(1)
  })

  it('writes the hint under the failure and where it happened', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          tests: [
            test('GreetingTests/testGreets()', {
              status: 'failed',
              issues: [
                Issue.make({
                  message: 'Snapshot does not match reference.',
                  location: twoAndTwo.location,
                }),
              ],
            }),
          ],
        }),
      )
        .split('\n')
        .slice(5, 9),
    ).toStrictEqual([
      'FAIL SampleTests/GreetingTests/testGreets()',
      'Snapshot does not match reference.',
      '  ❯ Tests/SampleTests/ArithmeticTests.swift:7',
      '  hint: If the change is intended, run xct -u to rewrite the reference; otherwise fix the code the snapshot shows.',
    ])
  })

  it('writes for the minimal reporter only the counts of a run that passed', () => {
    expect(
      textOf(RunReport.make({ ...run, tests: [test('ArithmeticTests/testAdds()')] }), true),
    ).toBe(['', ' Tests     1 passed (1)'].join('\n'))
  })

  it('writes for the minimal reporter what failed, how to run it again and the counts, with no duration', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          tests: [
            test('ArithmeticTests/testAdds()', { status: 'failed', issues: [twoAndTwo] }),
            test('ArithmeticTests/testSubtracts()'),
          ],
        }),
        true,
      ),
    ).toBe(
      [
        '',
        '× unit · mac · Sample · platform=macOS',
        '',
        '⎯⎯⎯ Failed Tests 1 ⎯⎯⎯',
        '',
        'FAIL SampleTests/ArithmeticTests/testAdds()',
        'XCTAssertEqual failed: ("4") is not equal to ("5") - two and two',
        '  ❯ Tests/SampleTests/ArithmeticTests.swift:7',
        '',
        ' log: /Users/me/Library/Caches/xct/Sample-0a1b2c3d/unit-mac/test.log',
        ' rerun: xct --last-failed',
        '',
        ' Tests     1 failed | 1 passed (2)',
      ].join('\n'),
    )
  })

  it('writes each failed test with what failed, where in the project, and what it attached', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          tests: [
            test('ArithmeticTests/testAdds()', {
              status: 'failed',
              issues: [twoAndTwo],
              attachments: ['/work/.xct/unit-mac/attachments/two.txt'],
            }),
            test('ArithmeticTests/testSubtracts()'),
          ],
          errors: [Issue.make({ message: 'The test runner crashed', location: null })],
        }),
      ),
    ).toBe(
      [
        '',
        '× unit · mac · Sample · platform=macOS',
        '',
        '⎯⎯⎯ Failed Tests 1 ⎯⎯⎯',
        '',
        'FAIL SampleTests/ArithmeticTests/testAdds()',
        'XCTAssertEqual failed: ("4") is not equal to ("5") - two and two',
        '  ❯ Tests/SampleTests/ArithmeticTests.swift:7',
        '  attachment: /work/.xct/unit-mac/attachments/two.txt',
        '',
        'ERROR The test runner crashed',
        '',
        ' log: /Users/me/Library/Caches/xct/Sample-0a1b2c3d/unit-mac/test.log',
        '',
        ' Tests     1 failed | 1 passed (2)',
        ' Duration  13.25s (build 12.40s, tests 850ms)',
      ].join('\n'),
    )
  })

  it('writes an error no test owns, even when every test passed', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          tests: [test('ArithmeticTests/testAdds()')],
          errors: [
            Issue.make({
              message: 'cannot export the attachments of the failed tests',
              location: null,
            }),
          ],
        }),
      )
        .split('\n')
        .slice(1, 6),
    ).toStrictEqual([
      '× unit · mac · Sample · platform=macOS',
      '',
      '⎯⎯⎯ Failed Tests 0 ⎯⎯⎯',
      '',
      'ERROR cannot export the attachments of the failed tests',
    ])
  })

  it('writes a failed build with why, and nothing about tests', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          ending: 'buildFailed',
          errors: [
            Issue.make({
              message: "cannot find 'ad' in scope",
              location: SourceLocation.make({
                file: '/elsewhere/Sources/Sample.swift',
                line: 3,
                column: 12,
              }),
            }),
          ],
        }),
      ),
    ).toBe(
      [
        '',
        'BUILD FAILED unit · mac · Sample · platform=macOS',
        " × cannot find 'ad' in scope",
        '  ❯ /elsewhere/Sources/Sample.swift:3:12',
        ' log: /Users/me/Library/Caches/xct/Sample-0a1b2c3d/unit-mac/test.log',
      ].join('\n'),
    )
  })

  it('writes the tests that passed only after failing, with their first failure', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          buildDuration: Duration.seconds(61),
          testDuration: Duration.seconds(65.6),
          tests: [test('ArithmeticTests/testFlaky()', { failedAttempts: 2, issues: [twoAndTwo] })],
        }),
      ),
    ).toBe(
      [
        '',
        '✓ unit · mac · Sample · platform=macOS',
        '',
        ' ↻ SampleTests/ArithmeticTests/testFlaky() passed after 2 failed attempts',
        '   XCTAssertEqual failed: ("4") is not equal to ("5") - two and two',
        '',
        ' Tests     1 passed | 1 flaky (1)',
        ' Duration  2m 7s (build 1m 1s, tests 1m 6s)',
      ].join('\n'),
    )
  })

  it.each([
    { ending: 'tested', notice: ' No test found' },
    { ending: 'interrupted', notice: ' Interrupted' },
  ] as const)('says when a run ends $ending with no tests', ({ ending, notice }) => {
    expect(
      textOf(RunReport.make({ ...run, ending }))
        .split('\n')
        .slice(1, 4),
    ).toStrictEqual(['↓ unit · mac · Sample · platform=macOS', '', notice])
  })

  it('lists the snapshots the library wrote and rewrote, with the reference it names, and not those that failed', () => {
    const greets = TestId.fromIdentifier('SampleTests', 'GreetingTests/testGreets()')
    const waves = TestId.fromIdentifier('SampleTests', 'GreetingTests/testWaves()')
    const bows = TestId.fromIdentifier('SampleTests', 'GreetingTests/testBows()')

    expect(
      textOf(
        RunReport.make({
          ...run,
          snapshots: [
            Snapshot.make({
              test: greets,
              change: 'written',
              file: `${DIRECTORY}/Tests/__Snapshots__/GreetingTests/testGreets.1.txt`,
            }),
            Snapshot.make({ test: waves, change: 'updated', file: null }),
            Snapshot.make({ test: bows, change: 'failed', file: null }),
          ],
        }),
      )
        .split('\n')
        .filter(line => line.startsWith(' +') || line.startsWith(' ~')),
    ).toStrictEqual([
      ' + SampleTests/GreetingTests/testGreets() ❯ Tests/__Snapshots__/GreetingTests/testGreets.1.txt',
      ' ~ SampleTests/GreetingTests/testWaves()',
    ])
  })

  it('marks a run --bail cancelled before any of its tests failed, and says so', () => {
    expect(
      textOf(
        RunReport.make({
          ...run,
          ending: 'cancelled',
          tests: [test('ArithmeticTests/testAdds()')],
        }),
      )
        .split('\n')
        .filter(line => line.startsWith('↓') || line.startsWith(' Cancelled')),
    ).toStrictEqual(['↓ unit · mac · Sample · platform=macOS', ' Cancelled by --bail'])
  })
})
