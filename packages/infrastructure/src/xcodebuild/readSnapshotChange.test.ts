import { describe, expect, it } from '@effect/vitest'
import readSnapshotChange from './readSnapshotChange'

// The messages follow swift-snapshot-testing's Sources/SnapshotTesting/AssertSnapshot.swift.
const REFERENCE = 'file:///Users/me/App/Tests/__Snapshots__/GreetingTests/testGreets.1.txt'

describe(readSnapshotChange, () => {
  it.each([
    {
      failure: `failed - No reference was found on disk. Automatically recorded snapshot: …\n\nopen "${REFERENCE}"\n\nRe-run "testGreets()" to assert against the newly-recorded snapshot.`,
      change: 'written',
      case: 'a missing reference it recorded',
    },
    {
      failure: `Record mode is on. Automatically recorded snapshot: …\n\nopen "${REFERENCE}"\n\nTurn record mode off and re-run "testGreets()" to assert against the newly-recorded snapshot`,
      change: 'written',
      case: 'a snapshot recorded in record mode',
    },
    {
      failure:
        'Snapshot does not match reference. A new snapshot was automatically recorded.\n\n@@ −1,1 +1,1 @@\n−Hello\n+Hello, xct',
      change: 'updated',
      case: 'a reference it rewrote',
    },
    {
      failure: 'Snapshot does not match reference.\n\n@@ −1,1 +1,1 @@\n−Hello\n+Hello, xct',
      change: 'failed',
      case: 'a snapshot that does not match its reference',
    },
    {
      failure:
        'No reference was found on disk. New snapshot was not recorded because recording is disabled',
      change: 'failed',
      case: 'a missing reference it may not record',
    },
    {
      failure: 'XCTAssertEqual failed: ("3") is not equal to ("4")',
      change: null,
      case: 'any other failure',
    },
  ])('$case: $change', ({ failure, change }) => {
    expect(readSnapshotChange(failure)).toBe(change)
  })
})
