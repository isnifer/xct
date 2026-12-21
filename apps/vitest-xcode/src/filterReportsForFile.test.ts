import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import { describe, expect, it } from 'vitest'
import filterReportsForFile from '#vitest-xcode/filterReportsForFile'

function makeBatchReport(): RunReport {
  return RunReport.make({
    name: 'sample',
    scheme: 'Sample',
    destination: 'mac',
    slowTestThreshold: Duration.seconds(1),
    ending: 'tested',
    buildDuration: Duration.millis(500),
    testDuration: Duration.millis(20),
    tests: [
      TestResult.make({
        id: TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testAdds()'),
        status: 'passed',
        duration: Duration.millis(2),
        issues: [],
        failedAttempts: 0,
        attachments: [],
      }),
      TestResult.make({
        id: TestId.fromIdentifier('SampleTests', 'Addition/Nested/addsNegative()'),
        status: 'passed',
        duration: Duration.millis(3),
        issues: [],
        failedAttempts: 0,
        attachments: [],
      }),
      TestResult.make({
        id: TestId.fromIdentifier('SampleTests', 'standaloneCheck()'),
        status: 'passed',
        duration: Duration.millis(1),
        issues: [],
        failedAttempts: 0,
        attachments: [],
      }),
    ],
    errors: [],
    snapshots: [],
    coverage: null,
    passesWithNoTests: true,
    retries: 0,
    log: '/tmp/test.log',
    iteration: null,
  })
}

describe(filterReportsForFile, () => {
  it('selects tests by top-level suite (including nested suites) and top-level @Test functions', () => {
    const report = makeBatchReport()

    const additionOnly = filterReportsForFile([report], ['Addition'], false)
    const standaloneOnly = filterReportsForFile([report], ['standaloneCheck'], false)

    expect(additionOnly[0]?.tests.map(test => test.id.toString())).toStrictEqual([
      'SampleTests/Addition/Nested/addsNegative()',
    ])
    expect(standaloneOnly[0]?.tests.map(test => test.id.toString())).toStrictEqual([
      'SampleTests/standaloneCheck()',
    ])
  })

  it('attaches build errors only when includeRunErrors is true', () => {
    const failedBuild = RunReport.make({
      name: 'broken',
      scheme: 'Broken',
      destination: 'mac',
      slowTestThreshold: Duration.seconds(1),
      ending: 'buildFailed',
      buildDuration: Duration.millis(400),
      testDuration: Duration.zero,
      tests: [],
      errors: [Issue.make({ message: 'compile error', location: null })],
      snapshots: [],
      coverage: null,
      passesWithNoTests: true,
      retries: 0,
      log: '/tmp/build.log',
      iteration: null,
    })

    expect(filterReportsForFile([failedBuild], ['BrokenTests'], true)).toHaveLength(1)
    expect(filterReportsForFile([failedBuild], ['BrokenTests'], false)).toHaveLength(0)
  })

  it('filters tests further when Vitest testNamePattern is set', () => {
    const report = makeBatchReport()
    const filtered = filterReportsForFile(
      [report],
      ['Addition', 'ArithmeticTests'],
      false,
      /testAdds/,
    )
    expect(filtered[0]?.tests.map(test => test.id.toString())).toStrictEqual([
      'SampleTests/ArithmeticTests/testAdds()',
    ])
  })
})
