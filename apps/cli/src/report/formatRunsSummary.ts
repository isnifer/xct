import { styleText } from 'node:util'
import type RunReport from '@xct/domain/entities/RunReport'
import * as Duration from 'effect/Duration'
import formatCounts from './formatCounts'
import formatDuration from './formatDuration'
import formatSnapshotCounts from './formatSnapshotCounts'
import markOf from './markOf'

/**
 * The runs of several devices together, after each wrote its own report: a line per run, the counts of them all, and
 * how long they took, which is the devices' time side by side, not the sum of the runs; the minimal reporter writes no
 * durations.
 */
export default function formatRunsSummary(
  reports: ReadonlyArray<RunReport>,
  took: Duration.Duration,
  minimal: boolean,
): string {
  return [
    '',
    ...reports.map(
      report =>
        ` ${markOf(report.outcome)} ${report.name} ${styleText('dim', '·')} ${
          report.outcome === 'buildFailed'
            ? styleText('red', 'build failed')
            : formatCounts(report.tests)
        }${
          minimal
            ? ''
            : ` ${styleText('dim', formatDuration(Duration.sum(report.buildDuration, report.testDuration)))}`
        }`,
    ),
    '',
    ...(reports.some(report => report.outcome === 'interrupted')
      ? [styleText('yellow', ' Interrupted')]
      : []),
    ` ${styleText('dim', 'Tests')}     ${formatCounts(reports.flatMap(report => report.tests))}`,
    ...formatSnapshotCounts(reports.flatMap(report => report.snapshots)),
    ...(minimal ? [] : [` ${styleText('dim', 'Duration')}  ${formatDuration(took)}`]),
  ].join('\n')
}
