import { styleText } from 'node:util'
import type RunReport from '@xct/domain/entities/RunReport'
import type Issue from '@xct/domain/value-objects/Issue'
import * as Duration from 'effect/Duration'
import findHint from './findHint'
import formatCounts from './formatCounts'
import formatDuration from './formatDuration'
import formatLineCoverage from './formatLineCoverage'
import formatSnapshotCounts from './formatSnapshotCounts'
import markOf from './markOf'

/**
 * A run once it ends, as vitest writes it: a failed build and why, or the failed tests with what
 * failed and where, the errors no test owns and the flaky tests; then the counts and how long it took. Paths inside
 * `directory` are written relative to it. The minimal reporter, as vitest's, leaves out a run that passed but for its
 * counts, says how to run the failed tests again, and writes no duration.
 */
export default function formatRunReport(
  report: RunReport,
  directory: string,
  minimal: boolean,
): string {
  const relative = (file: string) =>
    file.startsWith(`${directory}/`) ? file.slice(directory.length + 1) : file
  const describe = (issue: Issue) => {
    const hint = findHint(issue.message)
    return (
      styleText('red', issue.message)
      + (issue.location === null
        ? ''
        : `\n${styleText('dim', '  ❯ ')}${[
            relative(issue.location.file),
            issue.location.line,
            ...(issue.location.column === null ? [] : [issue.location.column]),
          ].join(':')}`)
      + (hint === null ? '' : `\n${styleText('yellow', '  hint: ')}${hint}`)
    )
  }
  const title = `${report.name} ${styleText('dim', `· ${report.scheme} · ${report.destination}`)}`

  if (report.outcome === 'buildFailed') {
    return [
      `\n${styleText(['red', 'bold'], 'BUILD FAILED')} ${title}`,
      ...report.errors.map(error => ` ${styleText('red', '×')} ${describe(error)}`),
      styleText('dim', ` log: ${report.log}`),
    ].join('\n')
  }

  const failed = report.tests.filter(test => test.status === 'failed')
  const recorded = report.snapshots.filter(snapshot => snapshot.change !== 'failed')
  const flaky = report.tests.filter(test => test.isFlaky)

  return [
    ...(minimal && report.outcome === 'passed' ? [] : [`\n${markOf(report.outcome)} ${title}`]),
    ...(failed.length > 0 || report.errors.length > 0
      ? [
          `\n${styleText('red', `⎯⎯⎯ Failed Tests ${failed.length} ⎯⎯⎯`)}`,
          ...failed.flatMap(test => [
            `\n${styleText(['red', 'bold'], 'FAIL')} ${test.id.toString()}`,
            ...test.issues.map(describe),
            ...test.attachments.map(attachment => styleText('dim', `  attachment: ${attachment}`)),
          ]),
          ...report.errors.map(
            error => `\n${styleText(['red', 'bold'], 'ERROR')} ${describe(error)}`,
          ),
          styleText('dim', `\n log: ${report.log}`),
        ]
      : []),
    ...(recorded.length > 0
      ? [
          '',
          ...recorded.map(
            snapshot =>
              ` ${styleText('green', snapshot.change === 'written' ? '+' : '~')} ${snapshot.test.toString()}${
                snapshot.file === null ? '' : styleText('dim', ` ❯ ${relative(snapshot.file)}`)
              }`,
          ),
        ]
      : []),
    ...(flaky.length > 0
      ? [
          '',
          ...flaky.flatMap(test => [
            ` ${styleText('yellow', '↻')} ${test.id.toString()} ${styleText(
              'dim',
              `passed after ${test.failedAttempts} failed attempt${test.failedAttempts === 1 ? '' : 's'}`,
            )}`,
            ...test.issues
              .slice(0, 1)
              .map(issue => styleText('dim', `   ${issue.message.split('\n')[0]}`)),
          ]),
        ]
      : []),
    ...(minimal && failed.length > 0 ? [styleText('dim', ' rerun: xct --last-failed')] : []),
    '',
    ...(report.outcome === 'noTests' ? [styleText('yellow', ' No test found')] : []),
    ...(report.outcome === 'cancelled' ? [styleText('yellow', ' Cancelled by --bail')] : []),
    ...(report.outcome === 'interrupted' ? [styleText('yellow', ' Interrupted')] : []),
    ` ${styleText('dim', 'Tests')}     ${formatCounts(report.tests)}`,
    ...formatSnapshotCounts(report.snapshots),
    ...(minimal
      ? []
      : [
          ` ${styleText('dim', 'Duration')}  ${formatDuration(Duration.sum(report.buildDuration, report.testDuration))} ${styleText(
            'dim',
            `(build ${formatDuration(report.buildDuration)}, tests ${formatDuration(report.testDuration)})`,
          )}`,
        ]),
    ...formatLineCoverage(report.coverage),
  ].join('\n')
}
