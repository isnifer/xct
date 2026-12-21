import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import LineCoverage from '@xct/domain/value-objects/LineCoverage'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TargetCoverage from '@xct/domain/value-objects/TargetCoverage'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import { describe, expect, it } from 'vitest'
import buildVitestFileTask from '#vitest-xcode/buildVitestFileTask'

function makeSampleReport(): RunReport {
  return RunReport.make({
    name: 'failing',
    scheme: 'Sample',
    destination: 'mac',
    slowTestThreshold: Duration.seconds(1),
    ending: 'tested',
    buildDuration: Duration.millis(500),
    testDuration: Duration.millis(25),
    tests: [
      TestResult.make({
        id: TestId.fromIdentifier('SampleTests', 'Addition/addsZero()'),
        status: 'passed',
        duration: Duration.millis(5),
        issues: [],
        failedAttempts: 0,
        attachments: [],
      }),
      TestResult.make({
        id: TestId.fromIdentifier('SampleTests', 'Addition/failsOnPurpose()'),
        status: 'failed',
        duration: Duration.millis(12),
        issues: [
          Issue.make({
            message: 'Expectation failed: Sample.add(1, 1) == 3',
            location: SourceLocation.make({
              file: 'Tests/SampleTests/SwiftTestingTests.swift',
              line: 8,
              column: null,
            }),
          }),
        ],
        failedAttempts: 0,
        attachments: [],
      }),
      TestResult.make({
        id: TestId.fromIdentifier('SampleTests', 'Addition/disabled()'),
        status: 'skipped',
        duration: Duration.zero,
        issues: [],
        failedAttempts: 0,
        attachments: [],
      }),
      TestResult.make({
        id: TestId.fromIdentifier('SampleTests', 'Addition/Nested/addsNegative()'),
        status: 'passed',
        duration: Duration.millis(8),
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

describe(buildVitestFileTask, () => {
  it('builds nested suites and propagates failure to parent suite and file', () => {
    const { file, packs, events } = buildVitestFileTask({
      filepath: '/repo/Tests/SampleTests/SwiftTestingTests.swift',
      root: '/repo',
      projectName: undefined,
      pool: 'xcode',
      reports: [makeSampleReport()],
    })

    const addition = file.tasks[0]
    expect(file.result?.state).toBe('fail')
    expect(addition?.type).toBe('suite')
    expect(addition?.name).toBe('Addition')
    expect(packs.length).toBeGreaterThan(0)
    expect([events[0]?.[1], events.at(-1)?.[1]]).toStrictEqual(['suite-prepare', 'suite-finished'])
  })

  it('maps failure locations, skipped tests and nested suites', () => {
    const { file } = buildVitestFileTask({
      filepath: '/repo/Tests/SampleTests/SwiftTestingTests.swift',
      root: '/repo',
      projectName: undefined,
      pool: 'xcode',
      reports: [makeSampleReport()],
    })

    const addition = file.tasks[0]
    if (addition?.type !== 'suite') {
      throw new Error('expected suite')
    }

    const failed = addition.tasks.find(task => task.name === 'failsOnPurpose()')
    const skipped = addition.tasks.find(task => task.name === 'disabled()')
    const nested = addition.tasks.find(task => task.name === 'Nested')

    expect(failed?.result?.state).toBe('fail')
    expect(failed?.result?.errors?.[0]?.stacks?.[0]).toStrictEqual({
      file: '/repo/Tests/SampleTests/SwiftTestingTests.swift',
      line: 8,
      column: 1,
      method: 'failsOnPurpose()',
    })
    expect([skipped?.mode, skipped?.result?.state]).toStrictEqual(['skip', 'skip'])
    expect([nested?.type, nested?.result?.state]).toStrictEqual(['suite', 'pass'])
  })

  it('surfaces build errors on the file task', () => {
    const report = RunReport.make({
      name: 'broken',
      scheme: 'Broken',
      destination: 'mac',
      slowTestThreshold: Duration.seconds(1),
      ending: 'buildFailed',
      buildDuration: Duration.millis(400),
      testDuration: Duration.zero,
      tests: [],
      errors: [
        Issue.make({
          message: 'cannot find x in scope',
          location: SourceLocation.make({
            file: 'Sources/Broken/Broken.swift',
            line: 3,
            column: 10,
          }),
        }),
      ],
      snapshots: [],
      coverage: null,
      passesWithNoTests: true,
      retries: 0,
      log: '/tmp/build.log',
      iteration: null,
    })

    const { file } = buildVitestFileTask({
      filepath: '/repo/Tests/BrokenTests/BrokenTests.swift',
      root: '/repo',
      projectName: undefined,
      pool: 'xcode',
      reports: [report],
    })

    expect(file.result?.state).toBe('fail')
    expect(file.result?.errors?.[0]?.message).toBe('cannot find x in scope')
  })

  it('attaches exported Xcode test attachments as Vitest annotations', () => {
    const report = RunReport.make({
      name: 'failing',
      scheme: 'Sample',
      destination: 'mac',
      slowTestThreshold: Duration.seconds(1),
      ending: 'tested',
      buildDuration: Duration.millis(100),
      testDuration: Duration.millis(10),
      tests: [
        TestResult.make({
          id: TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testFailsOnPurpose()'),
          status: 'failed',
          duration: Duration.millis(10),
          issues: [Issue.make({ message: 'boom', location: null })],
          failedAttempts: 0,
          attachments: ['/tmp/attachments/screenshot.png', '/tmp/attachments/two-and-two.txt'],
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

    const { file, events } = buildVitestFileTask({
      filepath: '/repo/Tests/SampleTests/ArithmeticTests.swift',
      root: '/repo',
      projectName: undefined,
      pool: 'xcode',
      reports: [report],
    })

    const suite = file.tasks[0]
    if (suite?.type !== 'suite') {
      throw new Error('expected suite')
    }
    const test = suite.tasks[0]
    if (test?.type !== 'test') {
      throw new Error('expected test')
    }

    expect(test.annotations).toStrictEqual([
      {
        type: 'attachment',
        message: 'screenshot.png',
        attachment: { path: '/tmp/attachments/screenshot.png', contentType: 'image/png' },
      },
      {
        type: 'attachment',
        message: 'two-and-two.txt',
        attachment: { path: '/tmp/attachments/two-and-two.txt', contentType: 'text/plain' },
      },
    ])
    expect(events.filter(([, kind]) => kind === 'test-annotation')).toHaveLength(2)
  })

  it('fails the file task when xccov line coverage is below threshold', () => {
    const report = RunReport.make({
      name: 'undercovered',
      scheme: 'Sample',
      destination: 'mac',
      slowTestThreshold: Duration.seconds(1),
      ending: 'tested',
      buildDuration: Duration.millis(100),
      testDuration: Duration.millis(10),
      tests: [],
      errors: [],
      snapshots: [],
      coverage: LineCoverage.make({
        targets: [
          TargetCoverage.make({ name: 'SampleTests', coveredLines: 5, executableLines: 10 }),
        ],
        threshold: { lines: 90, checked: true },
      }),
      passesWithNoTests: true,
      retries: 0,
      log: '/tmp/test.log',
      iteration: null,
    })

    const { file } = buildVitestFileTask({
      filepath: '/repo/Tests/SampleTests/ArithmeticTests.swift',
      root: '/repo',
      projectName: undefined,
      pool: 'xcode',
      reports: [report],
    })

    expect(file.result?.state).toBe('fail')
    expect(file.result?.errors?.[0]?.name).toBe('XcodeCoverageThresholdError')
    expect(file.result?.errors?.[0]?.message).toContain('50.00% is below threshold 90%')
  })
})
