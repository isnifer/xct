import type RunReport from '@xct/domain/entities/RunReport'
import type Issue from '@xct/domain/value-objects/Issue'
import * as Duration from 'effect/Duration'
import findHint from './findHint'

/**
 * Every run as one JSON document, as the Swift xct wrote it: `success` when every run passed, and each run with its
 * outcome, its tests and their issues with the hint xct has for them, its errors, snapshots, coverage and log.
 * Durations are in seconds; a value a run does not have is null.
 */
export default function formatJsonReport(reports: ReadonlyArray<RunReport>): string {
  const issueOf = (issue: Issue) => ({
    message: issue.message,
    file: issue.location?.file ?? null,
    line: issue.location?.line ?? null,
    column: issue.location?.column ?? null,
    hint: findHint(issue.message),
  })

  return JSON.stringify(
    {
      success: reports.every(report => report.outcome === 'passed'),
      runs: reports.map(report => ({
        name: report.name,
        scheme: report.scheme,
        destination: report.destination,
        iteration: report.iteration,
        outcome: report.outcome,
        buildDuration: Duration.toSeconds(report.buildDuration),
        testDuration: Duration.toSeconds(report.testDuration),
        tests: report.tests.map(test => ({
          id: test.id.toString(),
          target: test.id.target,
          suite: test.id.suite.join('/'),
          name: test.id.name,
          status: test.status,
          duration: Duration.toSeconds(test.duration),
          failedAttempts: test.failedAttempts,
          issues: test.issues.map(issueOf),
          attachments: test.attachments,
        })),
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
      })),
    },
    null,
    2,
  )
}
