import * as Schema from 'effect/Schema'

const DeviceType = Schema.Struct({ name: Schema.String, identifier: Schema.String })

/** The runtimes and simulators `xcrun simctl list -j devices runtimes` reports, in the parts xct reads. */
const SimulatorCatalog = Schema.Struct({
  runtimes: Schema.Array(
    Schema.Struct({
      identifier: Schema.String,
      platform: Schema.String,
      version: Schema.String,
      isAvailable: Schema.Boolean,
      supportedDeviceTypes: Schema.Array(DeviceType),
    }),
  ),
  devices: Schema.Record(
    Schema.String,
    Schema.Array(
      Schema.Struct({
        udid: Schema.String,
        name: Schema.String,
        state: Schema.String,
        dataPath: Schema.String,
        isAvailable: Schema.Boolean,
        deviceTypeIdentifier: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
})
type SimulatorCatalog = typeof SimulatorCatalog.Type

export default SimulatorCatalog
