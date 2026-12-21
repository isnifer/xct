import * as Schema from 'effect/Schema'
import DevicePlatform from '#application/config/DevicePlatform'
import { KNOWN_MODELS, KNOWN_VERSIONS } from '#application/config/knownSimulators.generated'
import Logging from '#application/config/Logging'
import StatusBar from '#application/config/StatusBar'

/** Settings simctl supports on iOS only: tvOS answers "unsupported" to them (checked with Xcode 27.2). */
const IOS_ONLY = [
  'passwordAutoFill',
  'statusBar',
  'appearance',
  'increaseContrast',
  'contentSize',
] as const

/** A simulator xct finds or creates by its model and OS, with the settings it applies before each run. */
const Simulator = Schema.Struct({
  platform: DevicePlatform,
  /** The device type, e.g. "iPhone 17 Pro". */
  model: Schema.Union([Schema.Literals(KNOWN_MODELS), Schema.StringForLiteralAutocomplete]).check(
    Schema.isNonEmpty(),
  ),
  os: Schema.optionalKey(
    Schema.Union([Schema.Literals(KNOWN_VERSIONS), Schema.StringForLiteralAutocomplete]).check(
      Schema.makeFilter(
        version =>
          /^\d+(\.\d+){0,2}$/.test(version) || `"${version}" is not a version like "26.2" or "26"`,
      ),
    ),
  ),
  /** The name of the simulator to use, when it is not named like its model. */
  simulator: Schema.optionalKey(Schema.NonEmptyString),
  settings: Schema.optionalKey(
    Schema.Struct({
      /** Off: text goes through the on-screen keyboard, and XCUITest does not wait for the shortcut bar. */
      hardwareKeyboard: Schema.optionalKey(Schema.Boolean),
      /** Off: iOS never offers to save a password over the app after a sign-in. */
      passwordAutoFill: Schema.optionalKey(Schema.Boolean),
      statusBar: Schema.optionalKey(StatusBar),
      appearance: Schema.optionalKey(Schema.Literals(['light', 'dark'])),
      increaseContrast: Schema.optionalKey(Schema.Boolean),
      /** The Dynamic Type size. */
      contentSize: Schema.optionalKey(
        Schema.Literals([
          'extra-small',
          'small',
          'medium',
          'large',
          'extra-large',
          'extra-extra-large',
          'extra-extra-extra-large',
          'accessibility-medium',
          'accessibility-large',
          'accessibility-extra-large',
          'accessibility-extra-extra-large',
          'accessibility-extra-extra-extra-large',
        ]),
      ),
      reduceMotion: Schema.optionalKey(Schema.Boolean),
      /** Per-subsystem logging levels applied with `log config --subsystem <name> --mode level:<level>`. */
      logging: Schema.optionalKey(Logging),
    }),
  ),
}).check(
  Schema.makeFilter(simulator =>
    simulator.platform === 'iOS'
      ? undefined
      : IOS_ONLY.filter(key => simulator.settings?.[key] !== undefined).map(key => ({
          path: ['settings', key],
          issue: 'exists only on iOS',
        })),
  ),
)

export default Simulator
