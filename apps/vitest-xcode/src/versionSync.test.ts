import { describe, expect, it } from 'vitest'
import cliPackage from '../../cli/package.json' with { type: 'json' }
import vitestXcodePackage from '../package.json' with { type: 'json' }

describe('package version sync', () => {
  it('keeps @isnifer/vitest-xcode version in sync with @isnifer/xct', () => {
    expect(vitestXcodePackage.version).toBe(cliPackage.version)
  })
})
