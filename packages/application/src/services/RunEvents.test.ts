import { describe, expect, it } from '@effect/vitest'
import TestAttempted from '@xct/domain/events/TestAttempted'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Stream from 'effect/Stream'
import RunEvents from './RunEvents'

const finished = (identifier: string) =>
  TestAttempted.make({
    run: 'unit · mac',
    attempt: TestAttempt.make({
      id: TestId.fromIdentifier('SampleTests', identifier),
      status: 'passed',
      duration: Duration.millis(5),
    }),
  })

describe(RunEvents, () => {
  it.effect('hands every subscriber the events in the order they were published', () =>
    Effect.gen(function* () {
      const events = yield* RunEvents
      const first = yield* Effect.forkChild(Stream.runCollect(Stream.take(events.subscribe, 2)))
      const second = yield* Effect.forkChild(Stream.runCollect(Stream.take(events.subscribe, 2)))
      yield* Effect.yieldNow

      yield* events.publishAll([finished('A/one()'), finished('A/two()')])

      const expected = [finished('A/one()'), finished('A/two()')]
      expect(yield* Fiber.join(first)).toStrictEqual(expected)
      expect(yield* Fiber.join(second)).toStrictEqual(expected)
    }).pipe(Effect.provide(RunEvents.layer)),
  )
})
