import { styleText } from 'node:util'
import type Snapshot from '@xct/domain/value-objects/Snapshot'

/** The Snapshots line as vitest writes it, the zero counts left out: ` Snapshots 1 failed | 2 written | 1 updated`; none when the tests compared no snapshot. */
export default function formatSnapshotCounts(
  snapshots: ReadonlyArray<Snapshot>,
): ReadonlyArray<string> {
  const counts = (
    [
      ['failed', 'red'],
      ['written', 'green'],
      ['updated', 'green'],
    ] as const
  ).flatMap(([change, color]) => {
    const count = snapshots.filter(snapshot => snapshot.change === change).length
    return count > 0 ? [styleText(color, `${count} ${change}`)] : []
  })

  return counts.length > 0
    ? [` ${styleText('dim', 'Snapshots')} ${counts.join(styleText('dim', ' | '))}`]
    : []
}
