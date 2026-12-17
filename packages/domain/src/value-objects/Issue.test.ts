import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as SchemaIssue from 'effect/SchemaIssue'
import Issue from './Issue'

describe(Issue, () => {
  it.effect('refuses an issue that says nothing', () =>
    Effect.gen(function* () {
      const refusal = yield* Effect.flip(Issue.makeEffect({ message: '', location: null }))

      expect(SchemaIssue.makeFormatterDefault()(refusal)).toBe(
        'Expected a value with a length of at least 1\n  at ["message"]',
      )
    }),
  )
})
