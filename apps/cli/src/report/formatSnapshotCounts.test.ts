import { stripVTControlCharacters } from 'node:util'
import { describe, expect, it } from '@effect/vitest'
import formatSnapshotCounts from './formatSnapshotCounts'

describe(formatSnapshotCounts, () => {
  it('counts the snapshots failed, written and updated, leaving out the changes none had', () => {
    expect(
      formatSnapshotCounts(['written', 'failed', 'written']).map(line =>
        stripVTControlCharacters(line),
      ),
    ).toStrictEqual([' Snapshots 1 failed | 2 written'])
  })

  it('writes no line when the tests compared no snapshot', () => {
    expect(formatSnapshotCounts([])).toStrictEqual([])
  })
})
