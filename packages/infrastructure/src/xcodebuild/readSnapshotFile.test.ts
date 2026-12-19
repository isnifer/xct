import { describe, expect, it } from '@effect/vitest'
import readSnapshotFile from './readSnapshotFile'

// The messages follow swift-snapshot-testing's Sources/SnapshotTesting/AssertSnapshot.swift.
describe(readSnapshotFile, () => {
  it('reads the reference a recorded snapshot names, as a path', () => {
    expect(
      readSnapshotFile(
        'failed - No reference was found on disk. Automatically recorded snapshot: …\n\nopen "file:///Users/me/My%20App/__Snapshots__/GreetingTests/testGreets.1.txt"\n\nRe-run "testGreets()" to assert against the newly-recorded snapshot.',
      ),
    ).toBe('/Users/me/My App/__Snapshots__/GreetingTests/testGreets.1.txt')
  })

  it('gives null for a failure that names no reference', () => {
    expect(
      readSnapshotFile(
        'Snapshot does not match reference. A new snapshot was automatically recorded.\n\n@@ −1,1 +1,1 @@\n−Hello\n+Hello, xct',
      ),
    ).toBeNull()
  })
})
