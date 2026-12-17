import { styleText } from 'node:util'
import type RunReport from '@xct/domain/entities/RunReport'
import type TestResult from '@xct/domain/entities/TestResult'
import * as Duration from 'effect/Duration'
import formatDuration from './formatDuration'
import markOf from './markOf'

/**
 * A line per suite of a run, as vitest writes a line per file: its mark, its run, its tests and how long they took, with
 * the failed and the slow tests under it. Suites come in the order their first test finished.
 */
export default function formatSuites(report: RunReport): string {
  const durationOf = (test: TestResult) =>
    styleText(report.isSlow(test) ? 'yellow' : 'dim', formatDuration(test.duration))

  return [...Map.groupBy(report.tests, test => [test.id.target, ...test.id.suite].join('/'))]
    .flatMap(([suite, tests]) => {
      const failed = tests.filter(test => test.status === 'failed').length
      const mark = markOf(
        failed > 0
          ? 'failed'
          : tests.every(test => test.status === 'skipped')
            ? 'skipped'
            : 'passed',
      )
      return [
        ` ${mark} ${styleText('dim', `|${report.name}|`)} ${suite} ${styleText('dim', '(')}${tests.length} test${
          tests.length === 1 ? '' : 's'
        }${failed > 0 ? styleText('red', ` | ${failed} failed`) : ''}${styleText('dim', ')')} ${styleText(
          'dim',
          formatDuration(Duration.ReducerSum.combineAll(tests.map(test => test.duration))),
        )}`,
        ...tests
          .filter(test => test.status === 'failed' || report.isSlow(test))
          .map(test => `   ${markOf(test.status)} ${test.id.name} ${durationOf(test)}`),
      ]
    })
    .join('\n')
}
