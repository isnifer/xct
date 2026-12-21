import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import ResultStreamEvent from './ResultStreamEvent'
import ResultStreamLineUnreadable from './ResultStreamLineUnreadable'

const decodeEvent = Schema.decodeEffect(Schema.fromJsonString(ResultStreamEvent))

/** xcodebuild writes its result stream one JSON event per line, in chunks that may end anywhere inside one. */
export default function decodeResultStream<E, R>(bytes: Stream.Stream<Uint8Array, E, R>) {
  return bytes.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.mapEffect((line, index) =>
      decodeEvent(line).pipe(
        Effect.mapError(() => new ResultStreamLineUnreadable({ line: index + 1 })),
      ),
    ),
  )
}
