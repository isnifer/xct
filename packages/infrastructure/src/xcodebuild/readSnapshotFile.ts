const OPEN = 'open "'
const FILE_LINE = `${OPEN}file://`

/** The reference file a failure of swift-snapshot-testing names in its `open "file://…"` line; null when it names none. */
export default function readSnapshotFile(failure: string): string | null {
  const start = failure.indexOf(FILE_LINE)
  if (start === -1) {
    return null
  }
  const url = failure.slice(start + OPEN.length, failure.indexOf('"', start + FILE_LINE.length))
  return decodeURIComponent(new URL(url).pathname)
}
