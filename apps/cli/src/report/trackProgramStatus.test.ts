import { describe, expect, it } from '@effect/vitest'
import RunReport from '@xct/domain/entities/RunReport'
import TestResult from '@xct/domain/entities/TestResult'
import RunBuilding from '@xct/domain/events/RunBuilding'
import RunFinished from '@xct/domain/events/RunFinished'
import RunsPlanned from '@xct/domain/events/RunsPlanned'
import RunStarted from '@xct/domain/events/RunStarted'
import TestAttempted from '@xct/domain/events/TestAttempted'
import Issue from '@xct/domain/value-objects/Issue'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import trackProgramStatus from './trackProgramStatus'

const SEQUENCE = /^\u001B\]7501;(.*)\u001B\\$/

const readSequence = (sequence: string | null) => {
  const body = sequence?.match(SEQUENCE)?.[1]
  if (body === undefined) {
    return sequence
  }
  const pairs = Object.fromEntries(body.split(':').map(pair => pair.split('=', 2)))
  return { ...pairs, msg: Buffer.from(pairs.msg, 'base64').toString() }
}
const attempted = (run: string, identifier: string, status: TestAttempt['status']) =>
  TestAttempted.make({
    run,
    attempt: TestAttempt.make({
      id: TestId.fromIdentifier('AppUITests', identifier),
      status,
      duration: Duration.seconds(1),
    }),
  })
const result = (identifier: string, status: TestResult['status']) =>
  TestResult.make({
    id: TestId.fromIdentifier('AppUITests', identifier),
    status,
    duration: Duration.seconds(1),
    issues: status === 'failed' ? [Issue.make({ message: 'XCTFail', location: null })] : [],
    failedAttempts: 0,
    attachments: [],
  })
const report = (name: string, fields: Partial<RunReport>) =>
  RunReport.make({
    name,
    scheme: 'App',
    destination: 'iPhone 18 Pro · iOS 27.3',
    slowTestThreshold: Duration.millis(300),
    ending: 'tested',
    buildDuration: Duration.seconds(10),
    testDuration: Duration.seconds(50),
    tests: [],
    errors: [],
    snapshots: [],
    coverage: null,
    passesWithNoTests: false,
    retries: 0,
    iteration: null,
    log: '/caches/ui/test.log',
    ...fields,
  })

describe(trackProgramStatus, () => {
  it('writes an OSC 7501 report of xct with its message in base64', () => {
    const status = trackProgramStatus()
    status.follow(RunsPlanned.make({ devices: ['mac'] }))

    expect(status.follow(RunStarted.make({ run: 'unit', device: 'mac' }))).toBe(
      '\u001B]7501;state=working:app=xct:msg=dW5pdDogc3RhcnRpbmc=\u001B\\',
    )
  })

  it('tells the run of one device on the record without id: starting, building, the counts by the last attempt of each test, then done, and the end of everything', () => {
    const status = trackProgramStatus()
    const passed = report('ui · iphone', {
      tests: [
        result('CounterTests/addsOne()', 'passed'),
        result('CounterTests/addsTwo()', 'passed'),
      ],
      retries: 1,
    })

    expect(
      [
        status.follow(RunsPlanned.make({ devices: ['iphone'] })),
        status.follow(RunStarted.make({ run: 'ui · iphone', device: 'iphone' })),
        status.follow(RunBuilding.make({ run: 'ui · iphone' })),
        status.follow(attempted('ui · iphone', 'CounterTests/addsOne()', 'failed')),
        status.follow(attempted('ui · iphone', 'CounterTests/addsOne()', 'passed')),
        status.follow(attempted('ui · iphone', 'CounterTests/addsTwo()', 'passed')),
        status.follow(RunFinished.make({ report: passed })),
        status.finish([passed]),
      ].map(readSequence),
    ).toStrictEqual([
      null,
      { state: 'working', app: 'xct', msg: 'ui · iphone: starting' },
      { state: 'working', app: 'xct', msg: 'ui · iphone: building' },
      { state: 'working', app: 'xct', msg: 'ui · iphone: 1 failed, 0 passed' },
      { state: 'working', app: 'xct', msg: 'ui · iphone: 1 passed' },
      { state: 'working', app: 'xct', msg: 'ui · iphone: 2 passed' },
      { state: 'done', app: 'xct', msg: 'ui · iphone: 2 passed' },
      { state: 'done', app: 'xct', msg: '2 passed' },
    ])
  })

  it('gives each of several devices its own record, and sets the record without id once every run ended', () => {
    const status = trackProgramStatus()
    const failed = report('ui · iphone', {
      tests: [
        result('CounterTests/addsOne()', 'failed'),
        result('CounterTests/addsTwo()', 'passed'),
      ],
    })
    const unbuilt = report('ui · apple-tv', {
      ending: 'buildFailed',
      errors: [Issue.make({ message: 'cannot find type Counter', location: null })],
    })

    expect(
      [
        status.follow(RunsPlanned.make({ devices: ['iphone', 'apple-tv'] })),
        status.follow(RunStarted.make({ run: 'ui · iphone', device: 'iphone' })),
        status.follow(RunStarted.make({ run: 'ui · apple-tv', device: 'apple-tv' })),
        status.follow(attempted('ui · iphone', 'CounterTests/addsOne()', 'failed')),
        status.follow(RunFinished.make({ report: unbuilt })),
        status.follow(RunFinished.make({ report: failed })),
        status.finish([failed, unbuilt]),
      ].map(readSequence),
    ).toStrictEqual([
      null,
      { state: 'working', app: 'xct', id: 'iphone', msg: 'ui · iphone: starting' },
      { state: 'working', app: 'xct', id: 'apple-tv', msg: 'ui · apple-tv: starting' },
      { state: 'working', app: 'xct', id: 'iphone', msg: 'ui · iphone: 1 failed, 0 passed' },
      { state: 'error', app: 'xct', id: 'apple-tv', msg: 'ui · apple-tv: build failed' },
      { state: 'error', app: 'xct', id: 'iphone', msg: 'ui · iphone: 1 failed, 1 passed' },
      { state: 'error', app: 'xct', msg: 'build failed' },
    ])
  })

  it('sets the record without id to idle once a run was interrupted, and to nothing when no run ran', () => {
    const status = trackProgramStatus()

    expect(
      [
        status.finish([
          report('ui · iphone', { tests: [result('CounterTests/addsOne()', 'passed')] }),
          report('ui · ipad', { ending: 'interrupted' }),
        ]),
        status.finish([]),
      ].map(readSequence),
    ).toStrictEqual([{ state: 'idle', app: 'xct', msg: '1 passed' }, null])
  })
})
