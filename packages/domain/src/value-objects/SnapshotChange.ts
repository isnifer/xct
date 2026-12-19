import * as Schema from 'effect/Schema'

/** What happened to a snapshot: `written` where there was no reference, `updated` over a reference it no longer matched, `failed` when it does not match its reference or has none it may record. */
const SnapshotChange = Schema.Literals(['written', 'updated', 'failed']).annotate({
  identifier: 'SnapshotChange',
})
type SnapshotChange = typeof SnapshotChange.Type

export default SnapshotChange
