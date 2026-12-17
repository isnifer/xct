import { describe, expect, it } from '@effect/vitest'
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

  it.each([
    { fields: { file: '', line: 1, column: null }, reason: 'a file with no path' },
    {
      fields: { file: '/work/Sum.swift', line: 0, column: null },
      reason: 'line 0: Xcode counts from 1',
    },
    {
      fields: { file: '/work/Sum.swift', line: 1.5, column: null },
      reason: 'a line between lines',
    },
    { fields: { file: '/work/Sum.swift', line: 1, column: 0 }, reason: 'column 0' },
  ])('refuses $reason', ({ fields }) => {
    expect(() => SourceLocation.make(fields)).toThrow('Schema validation failed')
  })
})
