import * as BunServices from '@effect/platform-bun/BunServices'
import { expect, layer } from '@effect/vitest'
import SimulatorReserved from '@xct/domain/events/SimulatorReserved'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import openSimulatorPane from './openSimulatorPane'

const ANCHOR = 'block:anchor'

const withFakeRex = (answer: string, exitCode = 0) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const bin = yield* fileSystem.makeTempDirectoryScoped()
    const calls = `${bin}/calls`
    yield* fileSystem.writeFileString(
      `${bin}/rex`,
      `#!/bin/sh\nprintf '%s\\n' "$*" >> '${calls}'\nprintf '%s' '${answer}'\nexit ${exitCode}\n`,
      { mode: 0o755 },
    )
    const path = process.env.PATH
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        process.env.PATH = `${bin}:${path}`
      }),
      () =>
        Effect.sync(() => {
          process.env.PATH = path
        }),
    )
    return {
      readCalls: Effect.map(fileSystem.readFileString(calls), text => text.trim().split('\n')),
    }
  })

layer(BunServices.layer, { excludeTestServices: true })('openSimulatorPane', it => {
  it.effect(
    'opens the first pane to the right of xct, each next one below the last, with its worker',
    () =>
      Effect.gen(function* () {
        const { readCalls } = yield* withFakeRex('{"block_ids":["block:new"]}')
        const where = { anchor: ANCHOR, xct: ['/bin/xct'], directory: '/work' }

        const blocks = [
          yield* openSimulatorPane(
            SimulatorReserved.make({ device: 'ipad', simulator: 'App iPad', worker: 1 }),
            {
              ...where,
              below: null,
            },
          ),
          yield* openSimulatorPane(
            SimulatorReserved.make({ device: 'ipad', simulator: 'App iPad 2', worker: 2 }),
            { ...where, below: 'block:first' },
          ),
        ]

        expect([blocks, yield* readCalls]).toStrictEqual([
          ['block:new', 'block:new'],
          [
            'split --focus=false --json --label xct sim ipad -c /work -b block:anchor --split right --ratio 35 -- /bin/xct sim ipad',
            'split --focus=false --json --label xct sim ipad 2 -c /work -b block:first --split below -- /bin/xct sim ipad --worker 2',
          ],
        ])
      }),
  )

  it.effect('fails with what rex said when it cannot split', () =>
    Effect.gen(function* () {
      yield* withFakeRex('', 1)

      const failure = yield* Effect.flip(
        openSimulatorPane(
          SimulatorReserved.make({ device: 'ipad', simulator: 'App iPad', worker: 1 }),
          {
            anchor: ANCHOR,
            below: null,
            xct: ['bun', '/work/xct.ts'],
            directory: '/work',
          },
        ),
      )

      expect(failure).toBe('rex split exited with 1: ')
    }),
  )
})
