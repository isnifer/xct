import readSnapshotChange from '#infrastructure/xcodebuild/readSnapshotChange'

/** Whether a failure is swift-snapshot-testing telling it recorded a snapshot, the only way it can report one. */
export default function isRecordedSnapshot(failure: string): boolean {
  const change = readSnapshotChange(failure)
  return change === 'written' || change === 'updated'
}
