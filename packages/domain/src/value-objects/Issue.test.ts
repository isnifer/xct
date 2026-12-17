import { describe, expect, it } from '@effect/vitest'
import Issue from './Issue'

describe(Issue, () => {
  it('refuses an issue that says nothing', () => {
    expect(() => Issue.make({ message: '', location: null })).toThrow('Schema validation failed')
  })
})
