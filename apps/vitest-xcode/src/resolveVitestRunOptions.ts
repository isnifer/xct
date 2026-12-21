type VitestRunConfigInput = {
  readonly bail?: number | undefined
  readonly retry?: number | { readonly count?: number | undefined } | undefined
  readonly updateSnapshot?: 'all' | 'new' | 'none' | undefined
  readonly testNamePattern?: RegExp | undefined
  readonly coverage?: boolean | undefined
  readonly isFiltered?: boolean | undefined
}

export type ResolvedVitestRunOptions = {
  readonly bail: number
  readonly retry: number | null
  readonly updateSnapshots: boolean
  readonly testNamePattern: RegExp | null
  readonly coverage: boolean
  readonly isFiltered: boolean
}

const REGEX_META = /[\\^$.*+?()[\]{}|]/

/** Extracts `xct` run options from Vitest's resolved CLI/config flags. */
export default function resolveVitestRunOptions(
  input: VitestRunConfigInput,
): ResolvedVitestRunOptions {
  const bail = input.bail !== undefined && input.bail > 0 ? Math.trunc(input.bail) : 0
  const retryCount =
    typeof input.retry === 'number'
      ? input.retry
      : typeof input.retry === 'object' && input.retry !== null
        ? input.retry.count
        : undefined
  const retry = retryCount !== undefined && retryCount > 0 ? Math.trunc(retryCount) : null
  const updateSnapshots = input.updateSnapshot === 'all'
  const testNamePattern = input.testNamePattern ?? null
  const coverage = input.coverage === true
  const isFiltered = input.isFiltered === true || testNamePattern !== null
  return { bail, retry, updateSnapshots, testNamePattern, coverage, isFiltered }
}

/**
 * When Vitest's `-t <pattern>` is a plain substring without regex metacharacters, narrows xcodebuild `-only-testing`
 * filters directly so non-matching tests are never executed.
 */
export function narrowFiltersByTestName(
  fileFilters: ReadonlyArray<string>,
  testNamePattern: RegExp | null,
): ReadonlyArray<string> {
  if (testNamePattern === null) {
    return fileFilters
  }
  const source = testNamePattern.source
  if (source.length > 0 && !REGEX_META.test(source)) {
    return [source]
  }
  return fileFilters
}
