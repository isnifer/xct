import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Schema from 'effect/Schema'
import * as SemVer from 'effect/SemVer'
import XcresultSchemaVersion from './XcresultSchemaVersion'

const decode = Schema.decodeUnknownSync(XcresultSchemaVersion)

layer(BunFileSystem.layer)('the schema version xct reads result bundles in', it => {
  it.effect(
    'is 0.3.0 when xcresulttool answers in a newer one by default, its help wrapping the version',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const help = yield* fileSystem.readFileString(
          `${import.meta.dirname}/../../fixtures/xcresulttool-help-test-results.txt`,
        )

        expect(SemVer.format(decode(help))).toBe('0.3.0')
      }),
  )

  it('is the default of an xcresulttool older than 0.3.0, which refuses 0.3.0', () => {
    expect(
      SemVer.format(decode('Get test results. Default schema\nversion: 0.2.1.\n\nUSAGE: …')),
    ).toBe('0.2.1')
  })

  it('refuses a help that names no default schema version', () => {
    expect(() => decode('USAGE: xcresulttool get test-results tests')).toThrow(
      'xcresulttool help names its default schema version',
    )
  })
})
