import { describe, expect, it } from '@effect/vitest'
import * as Equal from 'effect/Equal'
import * as SchemaIssue from 'effect/SchemaIssue'
import TestId from './TestId'

describe(TestId, () => {
  it.each([
    ['ArithmeticTests/testAdds()', ['ArithmeticTests'], 'testAdds()'],
    ['Screens/Login/opensTheKeyboard()', ['Screens', 'Login'], 'opensTheKeyboard()'],
    ['addsNumbers()', [], 'addsNumbers()'],
  ])('reads the suite path and the name of %s', (identifier, suite, name) => {
    const test = TestId.fromIdentifier('SampleTests', identifier)

    expect([test.target, test.suite, test.name]).toStrictEqual(['SampleTests', suite, name])
  })

  it.each([
    ['ArithmeticTests/testAdds()', 'SampleTests/ArithmeticTests/testAdds()'],
    ['addsNumbers()', 'SampleTests/addsNumbers()'],
  ])('writes %s in the form -only-testing takes', (identifier, id) => {
    expect(TestId.fromIdentifier('SampleTests', identifier).toString()).toBe(id)
  })

  it('is the same test whenever it names the same target, suite and test, so a retry counts once', () => {
    expect(
      Equal.equals(
        TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testAdds()'),
        TestId.fromIdentifier('SampleTests', 'ArithmeticTests/testAdds()'),
      ),
    ).toBe(true)
  })

  it.each([
    { target: '', identifier: 'ArithmeticTests/testAdds()', part: '["target"]' },
    { target: 'SampleTests', identifier: '', part: '["name"]' },
    { target: 'SampleTests', identifier: 'ArithmeticTests/', part: '["name"]' },
    { target: 'SampleTests', identifier: 'ArithmeticTests//testAdds()', part: '["suite"][1]' },
  ])(
    'refuses target $target with identifier $identifier: $part has no name',
    ({ target, identifier, part }) => {
      expect(() => TestId.fromIdentifier(target, identifier)).toThrow(
        expect.objectContaining({
          cause: expect.toSatisfy(
            cause =>
              SchemaIssue.isIssue(cause)
              && SchemaIssue.makeFormatterDefault()(cause)
                === `Expected a value with a length of at least 1\n  at ${part}`,
          ),
        }),
      )
    },
  )
})
