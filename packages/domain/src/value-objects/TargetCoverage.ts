import type * as Brand from 'effect/Brand'
import * as Schema from 'effect/Schema'

const LineCount = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** The lines of a target the tests ran, of the lines it can run, as xccov counts them. */
export default class TargetCoverage extends Schema.Class<
  TargetCoverage,
  Brand.Brand<'TargetCoverage'>
>('TargetCoverage')({
  name: Schema.NonEmptyString,
  coveredLines: LineCount,
  executableLines: LineCount,
}) {
  /** A target with no line to run is fully covered. */
  get percent(): number {
    return this.executableLines === 0 ? 100 : (this.coveredLines * 100) / this.executableLines
  }
}
