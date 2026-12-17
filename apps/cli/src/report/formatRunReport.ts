import { styleText } from 'node:util'
import type RunReport from '@xct/domain/entities/RunReport'
import type Issue from '@xct/domain/value-objects/Issue'
import * as Duration from 'effect/Duration'
import formatDuration from './formatDuration'
import markOf from './markOf'

/**
 * A run once it ends, as the Swift xct and vitest write it: a failed build and why, or the failed tests with what
 * failed and where, the errors no test owns and the flaky tests; then the counts and how long it took. Paths inside
 * `directory` are written relative to it.
 */
export default function formatRunReport(report: RunReport, directory: string): string {
  const describe = (issue: Issue) =>
    styleText('red', issue.message)
    + (issue.location === null
      ? ''
      : `\n${styleText('dim', '  ❯ ')}${[
          issue.location.file.startsWith(`${directory}/`)
            ? issue.location.file.slice(directory.length + 1)
            : issue.location.file,
          issue.location.line,
          ...(issue.location.column === null ? [] : [issue.location.column]),
        ].join(':')}`)
  const title = `${report.name} ${styleText('dim', `· ${report.scheme} · ${report.destination}`)}`

  if (report.outcome === 'buildFailed') {
    return [
      `\n${styleText(['red', 'bold'], 'BUILD FAILED')} ${title}`,
      ...report.errors.map(error => ` ${styleText('red', '×')} ${describe(error)}`),
    ].join('\n')
  }

  const failed = report.tests.filter(test => test.status === 'failed')
  const flaky = report.tests.filter(test => test.isFlaky)
  const counts = [
    ...(failed.length > 0 ? [styleText('red', `${failed.length} failed`)] : []),
    styleText('green', `${report.count('passed')} passed`),
    ...(flaky.length > 0 ? [styleText('yellow', `${flaky.length} flaky`)] : []),
    ...(report.count('expectedFailure') > 0
      ? [styleText('yellow', `${report.count('expectedFailure')} expected fail`)]
      : []),
    ...(report.count('skipped') > 0
      ? [styleText('yellow', `${report.count('skipped')} skipped`)]
      : []),
  ]

  return [
    `\n${markOf(report.outcome)} ${title}`,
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
    '',
    ...(report.outcome === 'noTests' ? [styleText('yellow', ' No test found')] : []),
    ...(report.outcome === 'interrupted' ? [styleText('yellow', ' Interrupted')] : []),
    ` ${styleText('dim', 'Tests')}     ${counts.join(styleText('dim', ' | '))} ${styleText('dim', `(${report.tests.length})`)}`,
    ` ${styleText('dim', 'Duration')}  ${formatDuration(Duration.sum(report.buildDuration, report.testDuration))} ${styleText(
      'dim',
      `(build ${formatDuration(report.buildDuration)}, tests ${formatDuration(report.testDuration)})`,
    )}`,
  ].join('\n')
}
