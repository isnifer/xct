import type SnapshotChange from '@xct/domain/value-objects/SnapshotChange'

/** What a failure of swift-snapshot-testing says happened to a snapshot; null for any other failure. */
export default function readSnapshotChange(failure: string): SnapshotChange | null {
  if (failure.includes('does not match reference.')) {
    return failure.includes('A new snapshot was automatically recorded.') ? 'updated' : 'failed'
  }
  if (failure.includes('No reference was found on disk.')) {
    return failure.includes('Automatically recorded snapshot') ? 'written' : 'failed'
  }
  return failure.includes('Record mode is on. Automatically recorded snapshot') ? 'written' : null
}
