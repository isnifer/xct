import * as Schema from 'effect/Schema'
import DevicePlatform from '#application/config/DevicePlatform'

/** A device connected to this Mac, tested only when named with `--device` or with `--physical`. */
const PhysicalDevice = Schema.Struct({
  platform: DevicePlatform,
  /** The identifier `xcrun devicectl list devices` shows. */
  udid: Schema.NonEmptyString,
})

export default PhysicalDevice
