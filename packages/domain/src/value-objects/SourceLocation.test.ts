import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as SchemaIssue from 'effect/SchemaIssue'
import SourceLocation from './SourceLocation'

describe(SourceLocation, () => {
  it('keeps a file, its line and its column', () => {
    const location = SourceLocation.make({ file: '/work/Sum.swift', line: 6, column: 25 })

    expect([location.file, location.line, location.column]).toStrictEqual([
      '/work/Sum.swift',
      6,
      25,
    ])
  })

  it.effect.each([
    {
      fields: { file: '', line: 1, column: null },
      refusal: 'Expected a value with a length of at least 1\n  at ["file"]',
    },
    {
      fields: { file: '/work/Sum.swift', line: 0, column: null },
      refusal: 'Expected a value greater than or equal to 1\n  at ["line"]',
    },
    {
      fields: { file: '/work/Sum.swift', line: 1.5, column: null },
      refusal: 'Expected an integer\n  at ["line"]',
    },
    {
      fields: { file: '/work/Sum.swift', line: 1, column: 0 },
      refusal: 'Expected a value greater than or equal to 1\n  at ["column"]',
    },
  ])('refuses $fields: $refusal', ({ fields, refusal }) =>
    Effect.gen(function* () {
      const issue = yield* Effect.flip(SourceLocation.makeEffect(fields))

      expect(SchemaIssue.makeFormatterDefault()(issue)).toBe(refusal)
    }),
  )
})
