import { relative } from 'node:path'
import type RunReport from '@xct/domain/entities/RunReport'
import type SourceLocation from '@xct/domain/value-objects/SourceLocation'
import type TestStatus from '@xct/domain/value-objects/TestStatus'

const SEPARATOR = ' · '
const noun = (count: number, singular: string, plural: string) => (count === 1 ? singular : plural)

/**
 * The runs as the Markdown job summary GitHub shows on the page of a job, as vitest's github-actions reporter writes it
 * with a run in place of a test file: the runs and the tests that failed and passed, the skipped ones, then the flaky
 * tests of each run, those closest to their last retry first, each linked to where it first failed when `links` says
 * where the repository and the commit are.
 */
export default function formatJobSummary(
  reports: ReadonlyArray<RunReport>,
  links: {
    readonly repository: string
    readonly commit: string
    readonly workspace: string
  } | null,
): string {
  const runsFailed = reports.filter(
    report =>
      report.outcome === 'failed'
      || report.outcome === 'buildFailed'
      || report.outcome === 'noTests',
  ).length
  const runsPassed = reports.filter(report => report.outcome === 'passed').length
  const tests = reports.flatMap(report => report.tests)
  const count = (status: TestStatus) => tests.filter(test => test.status === status).length
  const [failed, passed, expectedFail, skipped] = [
    count('failed'),
    count('passed'),
    count('expectedFailure'),
    count('skipped'),
  ]
  const flakyRuns = reports
    .map(report => ({
      report,
      flaky: report.tests
        .filter(test => test.isFlaky)
        .map(test => ({ test, ratio: test.failedAttempts / report.retries }))
        .toSorted((a, b) => b.ratio - a.ratio),
    }))
    .filter(({ flaky }) => flaky.length > 0)

  return [
    '## xct Test Report\n',
    '\n### Summary\n\n',
    `- **Test Files**: ${[
      ...(runsFailed > 0
        ? [`❌ **${runsFailed} ${noun(runsFailed, 'failure', 'failures')}**`]
        : []),
      ...(runsPassed > 0 ? [`✅ **${runsPassed} ${noun(runsPassed, 'pass', 'passes')}**`] : []),
      `${runsFailed + runsPassed} total`,
    ].join(SEPARATOR)}\n`,
    `- **Test Results**: ${[
      ...(failed > 0 ? [`❌ **${failed} ${noun(failed, 'failure', 'failures')}**`] : []),
      ...(passed > 0 ? [`✅ **${passed} ${noun(passed, 'pass', 'passes')}**`] : []),
      ...(expectedFail > 0
        ? [`🔵 **${expectedFail} expected ${noun(expectedFail, 'failure', 'failures')}**`]
        : []),
      `${failed + passed + expectedFail} total`,
    ].join(SEPARATOR)}\n`,
    ...(skipped > 0
      ? [`- **Other**: ${skipped} ${noun(skipped, 'skip', 'skips')}${SEPARATOR}${skipped} total\n`]
      : []),
    ...(flakyRuns.length > 0
      ? [
          '\n### Flaky Tests\n\nThese tests passed only after one or more retries, indicating potential instability.\n',
          ...flakyRuns.map(
            ({ report, flaky }) =>
              `\n##### \`${report.name}\` (${flaky.length} flaky tests)\n${flaky
                .map(({ test, ratio }) => {
                  const name = `\`${[test.id.target, ...test.id.suite, test.id.name].join(' > ')}\``
                  const location = test.issues
                    .map(issue => issue.location)
                    .find((place): place is SourceLocation => place !== null)
                  const retries = `passed on retry ${test.failedAttempts} out of ${report.retries}`
                  return `\n- ${
                    links === null || location === undefined
                      ? name
                      : `[${name}](https://github.com/${links.repository}/blob/${links.commit}/${relative(links.workspace, location.file)}#L${location.line})`
                  } (${ratio >= 0.8 ? `**${retries}**` : retries})`
                })
                .join('')}\n`,
          ),
        ]
      : []),
  ].join('')
}
