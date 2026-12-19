import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import SnapshotChange from '#domain/value-objects/SnapshotChange'
import TestId from '#domain/value-objects/TestId'

/** A snapshot a test compared and what happened to it; `file` is its reference, null when the library does not name it. */
export default class Snapshot extends Schema.Class<Snapshot, Brand.Brand<'Snapshot'>>('Snapshot')({
  test: TestId,
  change: SnapshotChange,
  file: Schema.NullOr(Schema.NonEmptyString),
}) {}
