import type Destination from '@xct/domain/value-objects/Destination'
import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type * as Scope from 'effect/Scope'
import type DevicePlatform from '#application/config/DevicePlatform'
import type Simulator from '#application/config/Simulator'
import type SimulatorModelMissing from '#application/errors/SimulatorModelMissing'
import type SimulatorRuntimeMissing from '#application/errors/SimulatorRuntimeMissing'

/**
 * The simulators the runs test on. `reserve` gives a simulator of the device, set up as its settings say, that no other
 * xct uses and that is none of `taken`, the ones this xct already tests on: the device's own simulator, else its next
 * copy (`Team iPad 2`). When the scope closes the simulator is shut down. `find` says which simulator a device would
 * reserve first, and on which runtime, without creating or booting it. `runtimes` are the simulator runtimes installed
 * and available, each with the models it runs.
 */
export default class SimulatorPool extends Context.Service<
  SimulatorPool,
  {
    readonly reserve: (
      device: { readonly name: string } & typeof Simulator.Type,
      taken: ReadonlyArray<string>,
    ) => Effect.Effect<
      {
        readonly udid: string
        /** The simulator's name, `Team iPad 2` for a copy. */
        readonly name: string
        readonly destination: Destination
        /** The simulator the device names, when another xct or a person uses it and this is its copy. */
        readonly copyOf: string | null
      },
      SimulatorRuntimeMissing | SimulatorModelMissing,
      Scope.Scope
    >
    readonly runtimes: Effect.Effect<
      ReadonlyArray<{
        readonly platform: typeof DevicePlatform.Type
        readonly version: string
        readonly models: ReadonlyArray<string>
      }>
    >
    readonly find: (device: typeof Simulator.Type) => Effect.Effect<
      {
        readonly name: string
        /** `iOS 27.3`. */
        readonly runtime: string
        /** False when the first run creates it. */
        readonly exists: boolean
      },
      SimulatorRuntimeMissing | SimulatorModelMissing
    >
  }
>()('@xct/application/ports/SimulatorPool') {}
