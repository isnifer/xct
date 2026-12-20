import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type PairedDevicesUnreadable from '#application/errors/PairedDevicesUnreadable'

/** The physical devices paired with this Mac: their identifier, name, platform, and whether this Mac reaches them now. */
export default class PairedDevices extends Context.Service<
  PairedDevices,
  {
    readonly list: Effect.Effect<
      ReadonlyArray<{
        readonly udid: string
        readonly name: string
        readonly platform: string
        readonly connected: boolean
      }>,
      PairedDevicesUnreadable
    >
  }
>()('@xct/application/ports/PairedDevices') {}
