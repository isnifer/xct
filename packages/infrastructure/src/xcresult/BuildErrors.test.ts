import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Schema from 'effect/Schema'
import BuildErrors from './BuildErrors'

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(BuildErrors))

layer(BunFileSystem.layer)('the build errors of a result bundle', it => {
  it.effect(
    'reads a compiler error with the file, line and column it points at, counted from 1',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const recorded = yield* fileSystem.readFileString(
          `${import.meta.dirname}/../../fixtures/build-results.json`,
        )

        expect(decode(recorded)).toStrictEqual([
          Issue.make({
            message: "Cannot convert value of type 'String' to specified type 'Int'",
            location: SourceLocation.make({
              file: '/work/Broken/Sources/Broken/Broken.swift',
              line: 1,
              column: 26,
            }),
          }),
        ])
      }),
  )

  it('reads an error that points at no source, such as a linker error, without a location', () => {
    expect(
      decode(JSON.stringify({ errors: [{ message: 'Undefined symbol: _answer' }] })),
    ).toStrictEqual([Issue.make({ message: 'Undefined symbol: _answer', location: null })])
  })

  it('refuses a source URL without the line it points at', () => {
    expect(() =>
      decode(
        JSON.stringify({
          errors: [{ message: 'Cannot find type', sourceURL: 'file:///work/Broken.swift' }],
        }),
      ),
    ).toThrow('a source URL names its file and starting line')
  })
})
