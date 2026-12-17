import type RunEvent from '@xct/domain/events/RunEvent'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as PubSub from 'effect/PubSub'
import * as Stream from 'effect/Stream'

/** What happens in the runs, for whoever shows it: the terminal, a Rex tab, a desktop window. */
export default class RunEvents extends Context.Service<
  RunEvents,
  {
    readonly publishAll: (events: ReadonlyArray<RunEvent>) => Effect.Effect<void>
    readonly subscribe: Stream.Stream<RunEvent>
  }
>()('@xct/application/services/RunEvents') {
  static readonly layer = Layer.effect(
    RunEvents,
    Effect.gen(function* () {
      const pubsub = yield* PubSub.bounded<RunEvent>({ capacity: 256 })
      yield* Effect.addFinalizer(() => PubSub.shutdown(pubsub))

      return RunEvents.of({
        publishAll: Effect.fn('RunEvents.publishAll')(function* (events: ReadonlyArray<RunEvent>) {
          yield* PubSub.publishAll(pubsub, events)
        }),
        subscribe: Stream.fromPubSub(pubsub),
      })
    }),
  )
}
