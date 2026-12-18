import { describe, expect, it } from '@effect/vitest'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import settleRecordedSnapshot from './settleRecordedSnapshot'

// The messages follow swift-snapshot-testing's Sources/SnapshotTesting/AssertSnapshot.swift.
const REFERENCE = 'file:///Users/me/App/Tests/__Snapshots__/GreetingTests/testGreets.1.txt'
const WRITTEN = `No reference was found on disk. Automatically recorded snapshot: …\n\nopen "${REFERENCE}"\n\nRe-run "testGreets()" to assert against the newly-recorded snapshot.`
const RECORD_MODE_ON = `Record mode is on. Automatically recorded snapshot: …\n\nopen "${REFERENCE}"\n\nTurn record mode off and re-run "testGreets()" to assert against the newly-recorded snapshot`
const REWRITTEN = `Snapshot does not match reference. A new snapshot was automatically recorded.\n\n@@ −1,1 +1,1 @@\n−Hello\n+Hello, xct`
const MISMATCH = 'Snapshot does not match reference.\n\n@@ −1,1 +1,1 @@\n−Hello\n+Hello, xct'
const NOT_RECORDED =
  'No reference was found on disk. New snapshot was not recorded because recording is disabled'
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
  it.each([
    { messages: [WRITTEN], status: 'passed', case: 'recorded its missing reference' },
    { messages: [RECORD_MODE_ON], status: 'passed', case: 'recorded in record mode' },
    { messages: [REWRITTEN], status: 'passed', case: 'rewrote a reference that no longer matched' },
    { messages: [WRITTEN, REWRITTEN], status: 'passed', case: 'recorded two snapshots' },
    { messages: [MISMATCH], status: 'failed', case: 'did not match its reference' },
    {
      messages: [NOT_RECORDED],
      status: 'failed',
      case: 'had no reference and might not record one',
    },
    {
      messages: [WRITTEN, ASSERTION],
      status: 'failed',
      case: 'recorded a snapshot and failed an assertion',
    },
  ])('a test that $case ends $status', ({ messages, status }) => {
    const settled = settleRecordedSnapshot(failedWith(...messages))

    expect([settled.status, settled.issues.length]).toStrictEqual([
      status,
      status === 'passed' ? 0 : messages.length,
    ])
  })
})
