import * as Schema from 'effect/Schema'
import NoScheme from '#application/errors/NoScheme'
import PairedDevicesUnreadable from '#application/errors/PairedDevicesUnreadable'
import SchemesUnreadable from '#application/errors/SchemesUnreadable'
import SeveralSchemes from '#application/errors/SeveralSchemes'
import SimulatorModelMissing from '#application/errors/SimulatorModelMissing'
import SimulatorRuntimeMissing from '#application/errors/SimulatorRuntimeMissing'
import XcodeUnavailable from '#application/errors/XcodeUnavailable'
import XctConfigInvalid from '#application/errors/XctConfigInvalid'
import XctConfigUnreadable from '#application/errors/XctConfigUnreadable'

/**
 * One thing the configuration needs, checked against this Mac without building, booting or creating anything: the
 * configuration itself, Xcode, a device, a run. `failure` keeps xct from running, `warning` is worth a look.
 */
const SetupCheck = Schema.Struct({
  level: Schema.Literals(['ok', 'warning', 'failure']),
  finding: Schema.Union([
    Schema.TaggedStruct('ConfigValid', {}),
    Schema.TaggedStruct('ConfigRefused', {
      error: Schema.Union([XctConfigInvalid, XctConfigUnreadable]),
    }),
    Schema.TaggedStruct('XcodeFound', { version: Schema.String }),
    Schema.TaggedStruct('XcodeTooOld', { version: Schema.String, minimum: Schema.Int }),
    Schema.TaggedStruct('XcodeWithoutSourceLocations', { version: Schema.String }),
    Schema.TaggedStruct('XcodeMissing', { error: XcodeUnavailable }),
    Schema.TaggedStruct('DeviceUnused', { device: Schema.String }),
    Schema.TaggedStruct('MacFound', { device: Schema.String }),
    Schema.TaggedStruct('SimulatorFound', {
      device: Schema.String,
      simulator: Schema.String,
      runtime: Schema.String,
      exists: Schema.Boolean,
    }),
    Schema.TaggedStruct('SimulatorMissing', {
      device: Schema.String,
      error: Schema.Union([SimulatorRuntimeMissing, SimulatorModelMissing]),
    }),
    Schema.TaggedStruct('PhysicalFound', { device: Schema.String, name: Schema.String }),
    Schema.TaggedStruct('PhysicalUnreachable', { device: Schema.String, name: Schema.String }),
    Schema.TaggedStruct('PhysicalNotPaired', { device: Schema.String, udid: Schema.String }),
    Schema.TaggedStruct('PhysicalOtherPlatform', {
      device: Schema.String,
      name: Schema.String,
      platform: Schema.String,
      expected: Schema.String,
    }),
    Schema.TaggedStruct('PairedDevicesMissing', {
      device: Schema.String,
      error: PairedDevicesUnreadable,
    }),
    Schema.TaggedStruct('RunLocated', {
      run: Schema.String,
      scheme: Schema.String,
      devices: Schema.Array(Schema.String),
    }),
    Schema.TaggedStruct('RunPathMissing', { run: Schema.String, path: Schema.String }),
    Schema.TaggedStruct('RunSchemeMissing', {
      run: Schema.String,
      scheme: Schema.String,
      schemes: Schema.Array(Schema.String),
    }),
    Schema.TaggedStruct('RunNotLocated', {
      run: Schema.String,
      error: Schema.Union([NoScheme, SeveralSchemes, SchemesUnreadable]),
    }),
  ]),
}).annotate({ identifier: 'SetupCheck' })
type SetupCheck = typeof SetupCheck.Type

export default SetupCheck
