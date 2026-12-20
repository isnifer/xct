import { stripVTControlCharacters } from 'node:util'
import type RunReport from '@xct/domain/entities/RunReport'
import type Issue from '@xct/domain/value-objects/Issue'
import * as Duration from 'effect/Duration'
import findHint from './findHint'

/** What XML 1.0 forbids or discourages, which vitest removes: https://gist.github.com/john-doherty/b9195065884cdbfd2017a4756e6409cc */
const NOT_XML =
  /[\0-\u0008\v\f\u000E-\u001F\u007F-\u0084\u0086-\u009F\uFFFD\p{Noncharacter_Code_Point}\p{Surrogate}]/gu
const INDENT = '    '

const escape = (value: string | number) =>
  stripVTControlCharacters(String(value))
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll(NOT_XML, '')
const secondsOf = (duration: Duration.Duration) =>
  (Duration.toMillis(duration) / 1000).toLocaleString('en-US', {
    useGrouping: false,
    maximumFractionDigits: 10,
  })
const element = (
  depth: number,
  name: string,
  attributes: Record<string, string | number>,
  children: ReadonlyArray<string>,
) => [
  `${INDENT.repeat(depth)}<${name} ${Object.entries(attributes)
    .map(([key, value]) => `${key}="${escape(value)}"`)
    .join(' ')}>`,
  ...children,
  `${INDENT.repeat(depth)}</${name}>`,
]
const failureOf = (issue: Issue) => {
  const hint = findHint(issue.message)
  return element(3, 'failure', { message: issue.message }, [
    escape(
      [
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
      ].join('\n'),
    ),
  ])
}

/**
 * Every run as JUnit XML, as vitest's junit reporter writes it with a run in place of a test file: a testsuite per run
 * on its device, sorted by name, a testcase per test named by its target, suites and name, with its failures or
 * skipped, and a testcase named by the run with a failure per error no test owns. Times are in seconds.
 */
export default function formatJunitReport(
  reports: ReadonlyArray<RunReport>,
  written: { readonly timestamp: string; readonly hostname: string },
): string {
  const suites = reports
    .map(report => {
      const testcases = [
        ...report.tests.map(test =>
          element(
            2,
            'testcase',
            {
              classname: report.name,
              name: [test.id.target, ...test.id.suite, test.id.name].join(' > '),
              time: secondsOf(test.duration),
            },
            test.status === 'failed'
              ? test.issues.flatMap(failureOf)
              : test.status === 'skipped'
                ? [`${INDENT.repeat(3)}<skipped/>`]
                : [],
          ),
        ),
        ...(report.errors.length > 0
          ? [
              element(
                2,
                'testcase',
                { classname: report.name, name: report.name, time: '0' },
                report.errors.flatMap(failureOf),
              ),
            ]
          : []),
      ]
      return {
        report,
        tests: testcases.length,
        failures: report.count('failed') + (report.errors.length > 0 ? 1 : 0),
        testcases,
      }
    })
    .toSorted((a, b) =>
      a.report.name < b.report.name ? -1 : a.report.name > b.report.name ? 1 : 0,
    )

  return [
    '<?xml version="1.0" encoding="UTF-8" ?>',
    ...element(
      0,
      'testsuites',
      {
        name: 'xct tests',
        tests: suites.reduce((sum, suite) => sum + suite.tests, 0),
        failures: suites.reduce((sum, suite) => sum + suite.failures, 0),
        errors: 0,
        time: secondsOf(Duration.ReducerSum.combineAll(reports.map(report => report.testDuration))),
      },
      suites.flatMap(({ report, tests, failures, testcases }) =>
        element(
          1,
          'testsuite',
          {
            name: report.name,
            timestamp: written.timestamp,
            hostname: written.hostname,
            tests,
            failures,
            errors: 0,
            skipped: report.count('skipped'),
            time: secondsOf(report.testDuration),
          },
          testcases.flat(),
        ),
      ),
    ),
  ].join('\n')
}
