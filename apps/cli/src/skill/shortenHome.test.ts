import { describe, expect, it } from '@effect/vitest'
import shortenHome from './shortenHome'

describe(shortenHome, () => {
  it('writes a path in the home directory from ~, and leaves any other path whole', () => {
    expect([
      shortenHome('/Users/an/.claude/skills/xct', '/Users/an'),
      shortenHome('/Users/anna/.claude/skills/xct', '/Users/an'),
      shortenHome('/work/.claude/skills/xct', '/Users/an'),
    ]).toStrictEqual([
      '~/.claude/skills/xct',
      '/Users/anna/.claude/skills/xct',
      '/work/.claude/skills/xct',
    ])
  })
})
