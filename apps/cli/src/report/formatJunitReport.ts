import type RunReport from '@xct/domain/entities/RunReport'
import type Issue from '@xct/domain/value-objects/Issue'
import * as Duration from 'effect/Duration'
import findHint from './findHint'

const escape = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const secondsOf = (duration: Duration.Duration) => Duration.toSeconds(duration).toFixed(3)
const elementOf = (tag: 'failure' | 'error', issue: Issue) => {
  const hint = findHint(issue.message)
  const detail = [
    issue.message,
    ...(issue.location === null
      ? []
      : [
          [
            issue.location.file,
            issue.location.line,
            ...(issue.location.column === null ? [] : [issue.location.column]),
          ].join(':'),
        ]),
    ...(hint === null ? [] : [`hint: ${hint}`]),
  ].join('\n')

  return `<${tag} message="${escape(issue.message.replace(/\n.*/s, ''))}">${escape(detail)}</${tag}>`
}

/**
 * Every run as JUnit XML, as the Swift xct wrote it, for CI systems that read JUnit: a testsuite per run on its device,
 * a testcase per test with its failures or skipped, and a testcase per error of the run, named by its scheme. Times are
 * in seconds.
 */
export default function formatJunitReport(reports: ReadonlyArray<RunReport>): string {
  const total = (count: (report: RunReport) => number) =>
    reports.reduce((sum, report) => sum + count(report), 0)

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="xct" tests="${total(report => report.tests.length)}" failures="${total(report => report.count('failed'))}" errors="${total(report => report.errors.length)}" skipped="${total(report => report.count('skipped'))}" time="${secondsOf(Duration.ReducerSum.combineAll(reports.map(report => report.testDuration)))}">`,
    ...reports.flatMap(report => [
      `  <testsuite name="${escape(report.name)}" tests="${report.tests.length}" failures="${report.count('failed')}" errors="${report.errors.length}" skipped="${report.count('skipped')}" time="${secondsOf(report.testDuration)}">`,
      ...report.tests.flatMap(test => {
        const testcase = `    <testcase classname="${escape([test.id.target, ...(test.id.suite.length === 0 ? [] : [test.id.suite.join('/')])].join('.'))}" name="${escape(test.id.name)}" time="${secondsOf(test.duration)}"`
        if (test.status === 'failed') {
          return [
            `${testcase}>`,
            ...test.issues.map(issue => `      ${elementOf('failure', issue)}`),
            '    </testcase>',
          ]
        }
        if (test.status === 'skipped') {
          return [`${testcase}>`, '      <skipped/>', '    </testcase>']
        }
        return [`${testcase}/>`]
      }),
      ...report.errors.flatMap(error => [
        `    <testcase classname="${escape(report.name)}" name="${escape(report.scheme)}" time="0.000">`,
        `      ${elementOf('error', error)}`,
        '    </testcase>',
      ]),
      '  </testsuite>',
    ]),
    '</testsuites>',
  ].join('\n')
}
