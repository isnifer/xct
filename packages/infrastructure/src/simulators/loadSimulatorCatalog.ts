import * as Effect from 'effect/Effect'
import * as ChildProcess from 'effect/process/ChildProcess'
import * as Schema from 'effect/Schema'
import captureCommand from '#infrastructure/process/captureCommand'
import SimulatorCatalog from '#infrastructure/simulators/SimulatorCatalog'

const decodeCatalog = Schema.decodeUnknownEffect(Schema.fromJsonString(SimulatorCatalog))

/** The runtimes and simulators of this Mac, as `xcrun simctl list -j devices runtimes` reports them now. */
const loadSimulatorCatalog = captureCommand(
  ChildProcess.make('xcrun', ['simctl', 'list', '-j', 'devices', 'runtimes']),
).pipe(
  Effect.orDie,
  Effect.flatMap(({ stdout, stderr, exitCode }) =>
    exitCode === 0
      ? decodeCatalog(stdout).pipe(Effect.orDie)
      : Effect.die(`xcrun simctl list exited with ${exitCode}: ${stderr.trim()}`),
  ),
)

export default loadSimulatorCatalog
