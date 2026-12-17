import type SimulatorReserved from '@xct/domain/events/SimulatorReserved'
import captureCommand from '@xct/infrastructure/process/captureCommand'
import * as Effect from 'effect/Effect'
import * as ChildProcess from 'effect/process/ChildProcess'
import * as Schema from 'effect/Schema'

const SPLIT_RIGHT_RATIO = '35'
const decodeSplit = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ block_ids: Schema.NonEmptyArray(Schema.String) })),
)

/**
 * A Rex pane that shows a simulator's screen with `xct sim`: the first to the right of `anchor`, the block xct runs in,
 * each next one below the pane opened before it, `below`. `xct` is how this xct starts itself. The new pane's block id.
 */
export default function openSimulatorPane(
  { device, worker }: SimulatorReserved,
  {
    anchor,
    below,
    xct,
    directory,
  }: {
    readonly anchor: string
    readonly below: string | null
    readonly xct: ReadonlyArray<string>
    readonly directory: string
  },
) {
  const [command = 'xct', ...prefix] = xct
  return captureCommand(
    ChildProcess.make('rex', [
      'split',
      '--focus=false',
      '--json',
      '--label',
      worker === 1 ? `xct sim ${device}` : `xct sim ${device} ${worker}`,
      '-c',
      directory,
      ...(below === null
        ? ['-b', anchor, '--split', 'right', '--ratio', SPLIT_RIGHT_RATIO]
        : ['-b', below, '--split', 'below']),
      '--',
      command,
      ...prefix,
      'sim',
      device,
      ...(worker === 1 ? [] : ['--worker', String(worker)]),
    ]),
  ).pipe(
    Effect.flatMap(({ stdout, stderr, exitCode }) =>
      exitCode === 0
        ? Effect.map(decodeSplit(stdout), ({ block_ids: [block] }) => block).pipe(
            Effect.mapError(String),
          )
        : Effect.fail(`rex split exited with ${exitCode}: ${stderr.trim()}`),
    ),
    Effect.mapError(String),
  )
}
