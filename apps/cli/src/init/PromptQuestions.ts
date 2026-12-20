import SetupQuestions from '@xct/application/ports/SetupQuestions'
import { Prompt } from 'effect/cli'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

/** The questions of `xct init` asked in the terminal: arrows move, space picks, Enter answers, Ctrl-C quits. */
const PromptQuestions = Layer.effect(
  SetupQuestions,
  Effect.gen(function* () {
    const services = Layer.succeedContext(yield* Effect.context<Prompt.Environment>())
    const ask = <A>(prompt: Prompt.Prompt<A>) =>
      Prompt.run(prompt).pipe(
        Effect.catchTag('QuitError', () => Effect.interrupt),
        Effect.provide(services),
      )

    return SetupQuestions.of({
      pickMany: (question, choices, offered) =>
        ask(
          Prompt.MultiSelect({
            message: question,
            choices: choices.map((title, value) => ({
              title,
              value,
              selected: offered === 'all',
            })),
            min: 1,
          }),
        ),
      pickOne: (question, choices) =>
        ask(
          Prompt.Select({
            message: question,
            choices: choices.map((title, value) => ({ title, value })),
          }),
        ),
    })
  }),
)

export default PromptQuestions
