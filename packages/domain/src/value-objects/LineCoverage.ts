import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'
import TargetCoverage from '#domain/value-objects/TargetCoverage'

/** The line coverage of a run: of each code target it measures, and of all of them together. */
export default class LineCoverage extends Schema.Class<LineCoverage, Brand.Brand<'LineCoverage'>>(
  'LineCoverage',
)({
  targets: Schema.Array(TargetCoverage),
  /** `coverage.lines`, the percent of lines below which the run fails; not checked when only some of the chosen tests ran. */
  threshold: Schema.NullOr(
    Schema.Struct({
      lines: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
      checked: Schema.Boolean,
    }),
  ),
}) {
  get isBelowThreshold(): boolean {
    return (
      this.threshold !== null && this.threshold.checked && this.all.percent < this.threshold.lines
    )
  }

  get all(): TargetCoverage {
    return TargetCoverage.make({
      name: 'All targets',
      coveredLines: this.targets.reduce((sum, target) => sum + target.coveredLines, 0),
      executableLines: this.targets.reduce((sum, target) => sum + target.executableLines, 0),
    })
  }
}
