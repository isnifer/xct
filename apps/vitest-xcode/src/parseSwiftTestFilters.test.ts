import { describe, expect, it } from 'vitest'
import parseSwiftTestFilters from '#vitest-xcode/parseSwiftTestFilters'

describe(parseSwiftTestFilters, () => {
  it('extracts XCTestCase classes', () => {
    const source = `
      import XCTest

      final class ArithmeticTests: XCTestCase {
        func testAdds() {}
      }
    `
    expect(parseSwiftTestFilters(source)).toStrictEqual(['ArithmeticTests'])
  })

  it('extracts top-level Swift Testing suites and ignores nested ones', () => {
    const source = `
      import Testing

      @Suite struct Addition {
        @Test func addsZero() {}

        @Suite struct Nested {
          @Test func addsNegative() {}
        }
      }
    `
    expect(parseSwiftTestFilters(source)).toStrictEqual(['Addition'])
  })

  it('handles multiline @Suite attributes and top-level @Test functions', () => {
    const source = `
      import Testing

      @Suite("Checkout")
      actor CheckoutSuite {
        @Test func pays() {}
      }

      @Test("Standalone")
      func standaloneCheck() {}
    `
    expect(parseSwiftTestFilters(source)).toStrictEqual(['CheckoutSuite', 'standaloneCheck'])
  })

  it('ignores commented declarations', () => {
    const source = `
      // final class DisabledTests: XCTestCase {}
      // @Suite struct CommentedSuite {}
    `
    expect(parseSwiftTestFilters(source)).toStrictEqual([])
  })
})
