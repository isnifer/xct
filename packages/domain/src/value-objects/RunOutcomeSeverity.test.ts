import { describe, expect, it } from '@effect/vitest'
import * as Array from 'effect/Array'
import RunOutcomeSeverity from './RunOutcomeSeverity'

describe(RunOutcomeSeverity, () => {
  it.each([
    { outcomes: ['passed', 'passed'], worst: 'passed' },
    { outcomes: ['passed', 'noTests'], worst: 'noTests' },
    { outcomes: ['passed', 'failed', 'passed'], worst: 'failed' },
    { outcomes: ['cancelled', 'failed', 'cancelled'], worst: 'failed' },
    { outcomes: ['passed', 'cancelled'], worst: 'cancelled' },
    { outcomes: ['failed', 'buildFailed', 'passed'], worst: 'buildFailed' },
    { outcomes: ['buildFailed', 'interrupted', 'failed'], worst: 'interrupted' },
  ] as const)('ranks $worst worst of $outcomes', ({ outcomes, worst }) => {
    expect(Array.max(outcomes, RunOutcomeSeverity)).toBe(worst)
  })
})
