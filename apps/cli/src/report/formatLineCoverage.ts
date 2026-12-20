import { styleText } from 'node:util'
import type LineCoverage from '@xct/domain/value-objects/LineCoverage'
import type TargetCoverage from '@xct/domain/value-objects/TargetCoverage'

const percentOf = (target: TargetCoverage) => String(Math.floor(target.percent * 100) / 100)

/**
 * The coverage report as vitest's text reporter writes it, with the lines only: all the targets, then each; then, as vitest
 * says it, that the run covered fewer lines than its threshold, or that it did not check it. None when the run measured none.
 */
export default function formatLineCoverage(coverage: LineCoverage | null): ReadonlyArray<string> {
  if (coverage === null) {
    return []
  }
  const rows = [
    { label: 'All targets', target: coverage.all },
    ...coverage.targets.map(target => ({ label: ` ${target.name}`, target })),
  ].map(({ label, target }) => ({
    label,
    percent: percentOf(target),
    lines: `${target.coveredLines}/${target.executableLines}`,
  }))
  const labelWidth = Math.max('Target'.length, ...rows.map(row => row.label.length)) + 2
  const linesWidth = Math.max('Lines'.length, ...rows.map(row => row.lines.length)) + 2
  const rule = `${'-'.repeat(labelWidth)}|${'-'.repeat(' % Lines '.length)}|${'-'.repeat(linesWidth)}`

  return [
    '',
    ' % Coverage report from xccov',
    rule,
    `${'Target'.padEnd(labelWidth)}| % Lines | Lines`,
    rule,
    ...rows.map(
      row => `${row.label.padEnd(labelWidth)}| ${row.percent.padStart(7)} | ${row.lines}`,
    ),
    rule,
    ...(coverage.threshold === null
      ? []
      : coverage.isBelowThreshold
        ? [
            styleText(
              'red',
              `ERROR: Coverage for lines (${percentOf(coverage.all)}%) does not meet the threshold of coverage.lines (${coverage.threshold.lines}%)`,
            ),
          ]
        : coverage.threshold.checked
          ? []
          : [
              styleText(
                'dim',
                ` coverage.lines (${coverage.threshold.lines}%) not checked: only some of the chosen tests ran`,
              ),
            ]),
  ]
}
