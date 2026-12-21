import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import { describe, expect, it } from 'vitest'
import createLiveFileSession from '#vitest-xcode/createLiveFileSession'

describe(createLiveFileSession, () => {
  it('streams passing attempts immediately and defers failed test-finished until final report', () => {
    const addsId = TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testAdds()')
    const failsId = TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testFailsOnPurpose()')

    const session = createLiveFileSession({
      filepath: '/repo/Tests/SampleTests/ArithmeticTests.swift',
      root: '/repo',
      projectName: undefined,
      pool: 'xcode',
      testIds: [addsId, failsId],
    })

    const passUpdate = session.recordAttempt(
      TestAttempt.make({ id: addsId, status: 'passed', duration: Duration.millis(2) }),
    )
    const failUpdate = session.recordAttempt(
      TestAttempt.make({ id: failsId, status: 'failed', duration: Duration.millis(10) }),
    )

    expect(passUpdate?.events.map(([, kind]) => kind)).toStrictEqual([
      'test-prepare',
      'test-finished',
    ])
    expect(failUpdate?.events.map(([, kind]) => kind)).toStrictEqual(['test-prepare'])

    const final = session.finish([
      RunReport.make({
        name: 'failing',
        scheme: 'Sample',
        destination: 'mac',
        slowTestThreshold: Duration.seconds(1),
        ending: 'tested',
        buildDuration: Duration.millis(100),
        testDuration: Duration.millis(12),
        tests: [
          TestResult.make({
            id: addsId,
            status: 'passed',
            duration: Duration.millis(2),
            issues: [],
            failedAttempts: 0,
            attachments: [],
          }),
          TestResult.make({
            id: failsId,
            status: 'failed',
            duration: Duration.millis(10),
            issues: [
              Issue.make({
                message: 'boom',
                location: SourceLocation.make({
                  file: 'Tests/SampleTests/ArithmeticTests.swift',
                  line: 7,
                  column: null,
                }),
              }),
            ],
            failedAttempts: 0,
            attachments: ['/tmp/shot.png'],
          }),
        ],
        errors: [],
        snapshots: [],
        coverage: null,
        passesWithNoTests: true,
        retries: 0,
        log: '/tmp/test.log',
        iteration: null,
      }),
    ])

    expect(final?.events.map(([, kind]) => kind)).toStrictEqual([
      'test-prepare',
      'test-annotation',
      'test-finished',
      'suite-finished',
      'suite-finished',
    ])
    expect(session.file.result?.state).toBe('fail')
  })
})
