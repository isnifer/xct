import { describe, expect, it } from '@effect/vitest'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import settleRecordedSnapshot from './settleRecordedSnapshot'

const WRITTEN = 'No reference was found on disk. Automatically recorded snapshot: …'
const REWRITTEN = 'Snapshot does not match reference. A new snapshot was automatically recorded.'
const ASSERTION = 'XCTAssertEqual failed: ("3") is not equal to ("4")'

const failedWith = (...messages: ReadonlyArray<string>) =>
  TestResult.make({
    id: TestId.fromIdentifier('SnapshotsTests', 'GreetingTests/testGreets()'),
    status: 'failed',
    duration: Duration.millis(12),
    issues: messages.map(message => Issue.make({ message, location: null })),
    failedAttempts: 0,
    attachments: [],
  })

describe(settleRecordedSnapshot, () => {
  it('passes a test whose every failure is a snapshot the library recorded, and drops those failures', () => {
    const settled = settleRecordedSnapshot(failedWith(WRITTEN, REWRITTEN))

    expect([settled.status, settled.issues]).toStrictEqual(['passed', []])
  })

  it('keeps a test failed when one of its failures is not a recorded snapshot', () => {
    const test = failedWith(WRITTEN, ASSERTION)

    expect(settleRecordedSnapshot(test)).toBe(test)
  })
})
