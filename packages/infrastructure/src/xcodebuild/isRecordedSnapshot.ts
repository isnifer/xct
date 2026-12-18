const RECORDED_SNAPSHOT_MESSAGES = [
  ['does not match reference.', 'A new snapshot was automatically recorded.'],
  ['No reference was found on disk.', 'Automatically recorded snapshot'],
  ['Record mode is on. Automatically recorded snapshot'],
] as const

/** Whether a failure is swift-snapshot-testing telling it recorded a snapshot, the only way it can report one. */
export default function isRecordedSnapshot(failure: string): boolean {
  return RECORDED_SNAPSHOT_MESSAGES.some(texts => texts.every(text => failure.includes(text)))
}
