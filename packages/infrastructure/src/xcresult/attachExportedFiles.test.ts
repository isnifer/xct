import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Schema from 'effect/Schema'
import attachExportedFiles from './attachExportedFiles'
import AttachmentsManifest from './AttachmentsManifest'

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(AttachmentsManifest))
const test = (identifier: string, status: 'failed' | 'passed') =>
  TestResult.make({
    id: TestId.fromIdentifier('AppUITests', identifier),
    status,
    duration: Duration.zero,
    issues:
      status === 'failed' ? [Issue.make({ message: 'failed on purpose', location: null })] : [],
    failedAttempts: 0,
    attachments: [],
  })
const filesOf = (tests: ReadonlyArray<TestResult>) =>
  Object.fromEntries(tests.map(result => [result.id.toString(), result.attachments]))

layer(BunFileSystem.layer)('the files xcresulttool exported for the tests', it => {
  it.effect(
    'belong to each failed test by its identifier, without the snapshots only Xcode opens',
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem
        const manifest = decode(
          yield* fileSystem.readFileString(
            `${import.meta.dirname}/../../fixtures/attachments-manifest.json`,
          ),
        )

        expect(
          filesOf(
            attachExportedFiles(
              [
                test('CounterXCTests/testFailsOnPurpose()', 'failed'),
                test('ServerSuiteTests/readsAMissingElement()', 'failed'),
                test('ServerSuiteTests/failsAnExpectation()', 'passed'),
              ],
              manifest,
              '/out',
            ),
          ),
        ).toStrictEqual({
          'AppUITests/CounterXCTests/testFailsOnPurpose()': [
            '/out/2AC15503-0432-4F90-A234-EC90E026B897.png',
            '/out/2C61AF72-CC3B-41E1-83B9-07C08A7A91F6.mp4',
          ],
          'AppUITests/ServerSuiteTests/readsAMissingElement()': [
            '/out/7D5DE8EC-53C4-49AA-BE04-21D9AE92EF65.txt',
            '/out/F2B4436A-0BD7-40FF-B90E-63F22D2A026B.txt',
            '/out/F37E0293-7C0D-46EF-9CC9-950C4DBF9C7E.jpeg',
            '/out/30B8880C-FF41-46C2-B58E-8616ECD6E7BF.jpeg',
          ],
          'AppUITests/ServerSuiteTests/failsAnExpectation()': [],
        })
      }),
  )

  it('give a test runner that crashed its crash log', () => {
    const runner = 'AppUITests-Runner (63234) encountered an error'

    expect(
      filesOf(
        attachExportedFiles(
          [test(runner, 'failed')],
          decode(
            JSON.stringify([
              { attachments: [{ exportedFileName: 'B4.ips' }], testIdentifier: runner },
            ]),
          ),
          '/out',
        ),
      ),
    ).toStrictEqual({ [`AppUITests/${runner}`]: ['/out/B4.ips'] })
  })

  it('leave a test of another target with the same identifier without them', () => {
    expect(
      filesOf(
        attachExportedFiles(
          [
            TestResult.make({
              ...test('Suite/test()', 'failed'),
              id: TestId.fromIdentifier('OtherTests', 'Suite/test()'),
            }),
          ],
          decode(
            JSON.stringify([
              {
                attachments: [{ exportedFileName: 'A.png' }],
                testIdentifier: 'Suite/test()',
                testIdentifierURL: 'test://com.apple.xcode/App/AppUITests/Suite/test',
              },
            ]),
          ),
          '/out',
        ),
      ),
    ).toStrictEqual({ 'OtherTests/Suite/test()': [] })
  })
})
