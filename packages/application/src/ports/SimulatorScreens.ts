import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type Simulator from '#application/config/Simulator'
import type SimulatorModelMissing from '#application/errors/SimulatorModelMissing'
import type SimulatorRuntimeMissing from '#application/errors/SimulatorRuntimeMissing'

/** The screens of the simulators a device tests on. */
export default class SimulatorScreens extends Context.Service<
  SimulatorScreens,
  {
    /**
     * The booted simulator that worker `worker` (from 1, in copy order) of another xct tests on for the device; for
     * worker 1 with no xct testing on the device, the first booted one of its simulator and its copies; else null.
     */
    readonly findShown: (
      device: typeof Simulator.Type,
      worker: number,
    ) => Effect.Effect<
      { readonly udid: string; readonly name: string } | null,
      SimulatorRuntimeMissing | SimulatorModelMissing
    >
    /** The simulator's screen as a PNG, or null when it gives none in time. */
    readonly capture: (udid: string) => Effect.Effect<Uint8Array | null>
  }
>()('@xct/application/ports/SimulatorScreens') {}
