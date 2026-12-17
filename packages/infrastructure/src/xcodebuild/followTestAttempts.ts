import LiveProgressLost from '@xct/domain/events/LiveProgressLost'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import type * as Deferred from 'effect/Deferred'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import followFile from '#infrastructure/followFile'
import decodeResultStream from '#infrastructure/xcodebuild/decodeResultStream'

/**
 * The attempts of a run as xcodebuild's result stream tells them. An event it cannot read ends them with
 * `LiveProgressLost`: Apple does not document the stream, and the run's results come from its result bundle anyway.
 */
export default function followTestAttempts(stream: string, exited: Deferred.Deferred<void>) {
  return decodeResultStream(followFile(stream, exited)).pipe(
    Stream.filter(Schema.is(TestAttempt)),
    Stream.catchTag('SchemaError', error =>
      Stream.make(LiveProgressLost.make({ reason: error.message })),
    ),
  )
}
