import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'

/**
 * Whoever sets xct up answers its questions: `pickMany` the indexes of one or more of the choices, the `offered` ones
 * picked at first; `pickOne` the index of one, the first offered.
 */
export default class SetupQuestions extends Context.Service<
  SetupQuestions,
  {
    readonly pickMany: (
      question: string,
      choices: ReadonlyArray<string>,
      offered: 'all' | 'none',
    ) => Effect.Effect<ReadonlyArray<number>>
    readonly pickOne: (question: string, choices: ReadonlyArray<string>) => Effect.Effect<number>
  }
>()('@xct/application/ports/SetupQuestions') {}
