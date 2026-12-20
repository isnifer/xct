import PairedDevicesUnreadable from '@xct/application/errors/PairedDevicesUnreadable'
import PairedDevices from '@xct/application/ports/PairedDevices'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Schema from 'effect/Schema'
import captureCommand from '#infrastructure/process/captureCommand'

/** What `devicectl list devices --json-output` writes of each device xct reads; simulators are listed too. */
const DeviceList = Schema.Struct({
  result: Schema.Struct({
    devices: Schema.Array(
      Schema.Struct({
        properties: Schema.Struct({
          hardware: Schema.Struct({
            udid: Schema.optionalKey(Schema.String),
            osPlatform: Schema.String,
            fidelity: Schema.String,
          }),
          state: Schema.Struct({ name: Schema.String }),
          connection: Schema.Struct({ state: Schema.String }),
        }),
      }),
    ),
  }),
})
const decodeDeviceList = Schema.decodeEffect(Schema.fromJsonString(DeviceList))

/** The physical devices paired with this Mac, as `xcrun devicectl list devices` reports them now. */
const DevicectlPairedDevices = Layer.effect(
  PairedDevices,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner
    const fileSystem = yield* FileSystem.FileSystem

    return PairedDevices.of({
      list: Effect.scoped(
        Effect.gen(function* () {
          const output = `${yield* fileSystem.makeTempDirectoryScoped()}/devices.json`
          const { stderr, exitCode } = yield* captureCommand(
            ChildProcess.make('xcrun', [
              'devicectl',
              'list',
              'devices',
              '--quiet',
              '--json-output',
              output,
            ]),
          ).pipe(Effect.provideService(ChildProcessSpawner, spawner))
          if (exitCode !== 0) {
            return yield* new PairedDevicesUnreadable({
              reason: stderr.trim() || `xcrun devicectl list devices exited with ${exitCode}`,
            })
          }
          const { result } = yield* decodeDeviceList(yield* fileSystem.readFileString(output))
          return result.devices.flatMap(({ properties: { hardware, state, connection } }) =>
            hardware.fidelity === 'physical' && hardware.udid !== undefined
              ? [
                  {
                    udid: hardware.udid,
                    name: state.name,
                    platform: hardware.osPlatform,
                    connected: connection.state === 'connected',
                  },
                ]
              : [],
          )
        }),
      ).pipe(
        Effect.catchTags({
          PlatformError: error =>
            Effect.fail(new PairedDevicesUnreadable({ reason: error.message })),
          SchemaError: error => Effect.fail(new PairedDevicesUnreadable({ reason: error.message })),
        }),
      ),
    })
  }),
)

export default DevicectlPairedDevices
