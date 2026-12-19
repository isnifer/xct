import { stripVTControlCharacters } from 'node:util'
import { describe, expect, it } from '@effect/vitest'
import Snapshot from '@xct/domain/value-objects/Snapshot'
import TestId from '@xct/domain/value-objects/TestId'
import formatSnapshotCounts from './formatSnapshotCounts'

const snapshot = (change: Snapshot['change']) =>
  Snapshot.make({
    test: TestId.fromIdentifier('SnapshotsTests', 'GreetingTests/testGreets()'),
    change,
    file: null,
  })

describe(formatSnapshotCounts, () => {
  it('counts the snapshots failed, written and updated, leaving out the changes none had', () => {
    expect(
      formatSnapshotCounts([snapshot('written'), snapshot('failed'), snapshot('written')]).map(
        line => stripVTControlCharacters(line),
      ),
    ).toStrictEqual([' Snapshots 1 failed | 2 written'])
  })

  it('writes no line when the tests compared no snapshot', () => {
    expect(formatSnapshotCounts([])).toStrictEqual([])
  })
})
