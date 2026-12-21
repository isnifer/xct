const XCTEST_CLASS = /\bclass\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*[^{]*\bXCTestCase\b/
const SUITE_ATTRIBUTE = /@Suite\b/
const SUITE_TYPE = /\b(?:struct|class|actor)\s+([A-Za-z_][A-Za-z0-9_]*)\b/
const TEST_ATTRIBUTE = /@Test\b/
const TEST_FUNC = /\bfunc\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/

/**
 * Extracts top-level XCTestCase classes, Swift Testing `@Suite` types and top-level `@Test` functions from a Swift
 * file so xcodebuild filters to only the tests declared in that file.
 */
export default function parseSwiftTestFilters(source: string): ReadonlyArray<string> {
  const filters: Array<string> = []
  const seen = new Set<string>()
  const add = (name: string) => {
    if (!seen.has(name)) {
      seen.add(name)
      filters.push(name)
    }
  }

  let depth = 0
  let pendingSuite = false
  let pendingTest = false

  for (const rawLine of source.split('\n')) {
    const line = rawLine.replace(/\/\/.*$/, '').trim()
    if (line.length === 0) {
      continue
    }

    if (depth === 0) {
      const xctest = XCTEST_CLASS.exec(line)
      if (xctest?.[1] !== undefined) {
        add(xctest[1])
        pendingSuite = false
        pendingTest = false
      } else {
        if (SUITE_ATTRIBUTE.test(line)) {
          pendingSuite = true
        }
        if (pendingSuite) {
          const suite = SUITE_TYPE.exec(line)
          if (suite?.[1] !== undefined) {
            add(suite[1])
            pendingSuite = false
          }
        }
        if (TEST_ATTRIBUTE.test(line)) {
          pendingTest = true
        }
        if (pendingTest) {
          const test = TEST_FUNC.exec(line)
          if (test?.[1] !== undefined) {
            add(test[1])
            pendingTest = false
          }
        }
      }
    }

    for (const char of line) {
      if (char === '{') {
        depth += 1
      } else if (char === '}') {
        depth = Math.max(0, depth - 1)
      }
    }
  }

  return filters
}
