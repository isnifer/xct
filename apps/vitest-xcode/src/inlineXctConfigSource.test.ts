import * as NodePath from '@effect/platform-node/NodePath'
import XctConfigSource from '@xct/application/ports/XctConfigSource'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { describe, expect, it } from 'vitest'
import inlineXctConfigSource from '#vitest-xcode/inlineXctConfigSource'

describe(inlineXctConfigSource, () => {
  it('decodes an inline xct config relative to the Vitest root without xct.config.ts', async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const source = yield* XctConfigSource
        return yield* source.find('/repo/Fixtures/Sample')
      }).pipe(
        Effect.provide(
          inlineXctConfigSource({
            macs: { mac: {} },
            runs: [{ name: 'unit', devices: ['mac'] }],
          }).pipe(Layer.provide(NodePath.layer)),
        ),
      ),
    )

    expect(result.directory).toBe('/repo/Fixtures/Sample')
    expect(result.file).toBe('/repo/Fixtures/Sample/vitest.config.ts')
    expect(result.config.runs[0]?.name).toBe('unit')
  })

  it('rejects an invalid inline config with XctConfigInvalid', async () => {
    const exit = await Effect.runPromiseExit(
      Effect.gen(function* () {
        const source = yield* XctConfigSource
        return yield* source.find('/repo/Fixtures/Sample')
      }).pipe(
        Effect.provide(
          inlineXctConfigSource({
            macs: { mac: {} },
            runs: [],
          }).pipe(Layer.provide(NodePath.layer)),
        ),
      ),
    )

    expect(exit._tag).toBe('Failure')
  })
})
