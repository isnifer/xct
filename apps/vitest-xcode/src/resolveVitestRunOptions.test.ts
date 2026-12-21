import { describe, expect, it } from 'vitest'
import resolveVitestRunOptions, {
  narrowFiltersByTestName,
} from '#vitest-xcode/resolveVitestRunOptions'

describe(resolveVitestRunOptions, () => {
  it('maps bail, retry, updateSnapshot and testNamePattern from Vitest config', () => {
    const pattern = /testAdds/i
    expect(
      resolveVitestRunOptions({
        bail: 2,
        retry: 3,
        updateSnapshot: 'all',
        testNamePattern: pattern,
        coverage: true,
      }),
    ).toStrictEqual({
      bail: 2,
      retry: 3,
      updateSnapshots: true,
      testNamePattern: pattern,
      coverage: true,
      isFiltered: true,
    })
  })

  it('keeps retry null when Vitest retry is omitted or zero so xct.config.ts retry applies', () => {
    expect(resolveVitestRunOptions({ bail: 0, retry: 0, updateSnapshot: 'new' })).toStrictEqual({
      bail: 0,
      retry: null,
      updateSnapshots: false,
      testNamePattern: null,
      coverage: false,
      isFiltered: false,
    })
    expect(resolveVitestRunOptions({ retry: { count: 2 } }).retry).toBe(2)
  })

  it('narrows xcodebuild filters for plain substring -t patterns and keeps file filters for regexes', () => {
    expect(narrowFiltersByTestName(['ArithmeticTests'], /testAdds/i)).toStrictEqual(['testAdds'])
    expect(narrowFiltersByTestName(['ArithmeticTests'], /test(Adds|Skips)/)).toStrictEqual([
      'ArithmeticTests',
    ])
    expect(narrowFiltersByTestName(['ArithmeticTests'], null)).toStrictEqual(['ArithmeticTests'])
  })
})
