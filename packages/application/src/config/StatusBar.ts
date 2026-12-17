import * as DateTime from 'effect/DateTime'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

/**
 * simctl shows any text verbatim, but a string that starts as a date must be an ISO 8601 date and time with fractions
 * of a second: it refuses "2026-12-14T05:41:00Z" and "2026-12-14" (checked with Xcode 27.2).
 */
const isTimeSimctlTakes = (text: string) =>
  !/^\d{4}-/.test(text)
  || (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+(Z|[+-]\d{2}:\d{2})$/.test(text)
    && Option.isSome(DateTime.make(text)))

const Bars = (maximum: number) => Schema.Int.check(Schema.isBetween({ minimum: 0, maximum }))

/** The overrides of `xcrun simctl status_bar <udid> override`, under the same names. */
const StatusBar = Schema.Struct({
  time: Schema.optionalKey(
    Schema.String.check(
      Schema.makeFilter(
        text =>
          isTimeSimctlTakes(text)
          || `"${text}" is a date simctl refuses: write it with fractions of a second, e.g. "2026-12-14T05:41:00.000Z", or text such as "9:41"`,
      ),
    ),
  ),
  dataNetwork: Schema.optionalKey(
    Schema.Literals([
      'hide',
      'wifi',
      '3g',
      '4g',
      'lte',
      'lte-a',
      'lte+',
      '5g',
      '5g+',
      '5g-uwb',
      '5g-uc',
    ]),
  ),
  wifiMode: Schema.optionalKey(Schema.Literals(['searching', 'failed', 'active'])),
  wifiBars: Schema.optionalKey(Bars(3)),
  cellularMode: Schema.optionalKey(
    Schema.Literals(['notSupported', 'searching', 'failed', 'active']),
  ),
  cellularBars: Schema.optionalKey(Bars(4)),
  operatorName: Schema.optionalKey(Schema.String),
  batteryState: Schema.optionalKey(Schema.Literals(['charging', 'charged', 'discharging'])),
  batteryLevel: Schema.optionalKey(Bars(100)),
}).check(Schema.makeFilter(bar => Object.keys(bar).length > 0 || 'must have at least one override'))

export default StatusBar
