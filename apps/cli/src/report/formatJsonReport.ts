import type RunReport from '@xct/domain/entities/RunReport'
import type TestResult from '@xct/domain/entities/TestResult'
import type Issue from '@xct/domain/value-objects/Issue'
import * as Duration from 'effect/Duration'
import findHint from './findHint'

/**
 * Every run as one JSON document, as vitest's json reporter writes it: a run is a test file, the target and the suites of
 * a test its ancestor titles, durations in milliseconds. What vitest has no field for (each issue with where it failed
 * and the hint xct has for it, attachments, the run's errors, snapshots, coverage and log) is in `meta`.
 */
export default function formatJsonReport(
  reports: ReadonlyArray<RunReport>,
  startTime: number,
): string {
  const issueOf = (issue: Issue) => ({
    message: issue.message,
    file: issue.location?.file ?? null,
    line: issue.location?.line ?? null,
    column: issue.location?.column ?? null,
    hint: findHint(issue.message),
  })
  const tests = reports.flatMap(report => report.tests)
  const isPassed = (report: RunReport) =>
    report.outcome === 'passed' || report.outcome === 'cancelled'
  const suitesOf = (test: TestResult) =>
    [test.id.target, ...test.id.suite].map((_, depth, titles) =>
      titles.slice(0, depth + 1).join('/'),
    )
  const suitesFailed = reports.flatMap(report => {
    const failed = new Set(report.tests.filter(test => test.status === 'failed').flatMap(suitesOf))
    return [
      !isPassed(report),
      ...[...new Set(report.tests.flatMap(suitesOf))].map(suite => failed.has(suite)),
    ]
  })
  const failedSuites = suitesFailed.filter(Boolean).length

  return JSON.stringify({
    numTotalTestSuites: suitesFailed.length,
    numPassedTestSuites: suitesFailed.length - failedSuites,
    numFailedTestSuites: failedSuites,
    numPendingTestSuites: 0,
    numTotalTests: tests.length,
    numPassedTests: tests.filter(
      test => test.status === 'passed' || test.status === 'expectedFailure',
    ).length,
    numFailedTests: tests.filter(test => test.status === 'failed').length,
    numPendingTests: tests.filter(test => test.status === 'skipped').length,
    numTodoTests: 0,
    startTime,
    success: reports.every(report => report.outcome === 'passed'),
    testResults: reports.map(report => ({
      assertionResults: report.tests.map(test => {
        const ancestorTitles = [test.id.target, ...test.id.suite]
        return {
          ancestorTitles,
          fullName: [...ancestorTitles, test.id.name].join(' '),
          status: {
            passed: 'passed',
            expectedFailure: 'passed',
            failed: 'failed',
            skipped: 'skipped',
          }[test.status],
          title: test.id.name,
          duration: Duration.toMillis(test.duration),
          failureMessages: test.status === 'failed' ? test.issues.map(issue => issue.message) : [],
          meta: {
            id: test.id.toString(),
            failedAttempts: test.failedAttempts,
            issues: test.issues.map(issueOf),
            attachments: test.attachments,
          },
        }
      }),
      status: isPassed(report) ? 'passed' : 'failed',
      message: report.errors[0]?.message ?? '',
      name: report.name,
      meta: {
        scheme: report.scheme,
        destination: report.destination,
        iteration: report.iteration,
        outcome: report.outcome,
        buildDuration: Duration.toMillis(report.buildDuration),
        testDuration: Duration.toMillis(report.testDuration),
        errors: report.errors.map(issueOf),
        snapshots: report.snapshots.map(snapshot => ({
          test: snapshot.test.toString(),
          change: snapshot.change,
          file: snapshot.file,
        })),
        coverage:
          report.coverage === null
            ? null
            : {
                targets: report.coverage.targets.map(target => ({
                  name: target.name,
                  coveredLines: target.coveredLines,
                  executableLines: target.executableLines,
                })),
                threshold: report.coverage.threshold,
              },
        logPath: report.log,
      },
    })),
  })
}
