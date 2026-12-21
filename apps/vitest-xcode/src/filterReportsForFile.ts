import RunReport from '@xct/domain/entities/RunReport'
import type TestResult from '@xct/domain/entities/TestResult'

function matchesFileFilters(test: TestResult, filters: ReadonlySet<string>): boolean {
  const topSuite = test.id.suite[0]
  if (topSuite !== undefined) {
    return filters.has(topSuite)
  }
  const bareName = test.id.name.replace(/\([^)]*\)$/, '')
  return filters.has(test.id.name) || filters.has(bareName)
}

/**
 * Slices shared `RunReport`s from a batched xcodebuild run down to the tests belonging to one Swift file.
 * Build-level and run-level errors are attached only when `includeRunErrors` is true so they are not repeated per file.
 */
export default function filterReportsForFile(
  reports: ReadonlyArray<RunReport>,
  fileFilters: ReadonlyArray<string>,
  includeRunErrors: boolean,
): ReadonlyArray<RunReport> {
  const filterSet = new Set(fileFilters)
  const sliced: Array<RunReport> = []

  for (const report of reports) {
    if (report.ending === 'buildFailed') {
      if (includeRunErrors) {
        sliced.push(report)
      }
      continue
    }

    const tests = report.tests.filter(test => matchesFileFilters(test, filterSet))
    const errors = includeRunErrors ? report.errors : []
    if (tests.length === 0 && errors.length === 0) {
      continue
    }

    sliced.push(
      RunReport.make({
        name: report.name,
        scheme: report.scheme,
        destination: report.destination,
        slowTestThreshold: report.slowTestThreshold,
        ending: report.ending,
        buildDuration: report.buildDuration,
        testDuration: report.testDuration,
        tests,
        errors,
        snapshots: report.snapshots,
        coverage: report.coverage,
        passesWithNoTests: true,
        retries: report.retries,
        log: report.log,
        iteration: report.iteration,
      }),
    )
  }

  return sliced
}
