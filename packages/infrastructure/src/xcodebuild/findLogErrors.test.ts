import { describe, expect, it } from '@effect/vitest'
import Issue from '@xct/domain/value-objects/Issue'
import findLogErrors from './findLogErrors'

const NO_SCHEME =
  'The workspace named "Sample" does not contain a scheme named "Nope". The "-list" option can be used to find the names of the schemes in the workspace.'

describe(findLogErrors, () => {
  it('finds the errors xcodebuild itself prints, once each, in their order', () => {
    expect(
      findLogErrors(
        [
          'Command line invocation:',
          '    /Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild build-for-testing -scheme Nope',
          '',
          `xcodebuild: error: ${NO_SCHEME}`,
          'xcodebuild: error: Unable to find a destination',
          `xcodebuild: error: ${NO_SCHEME}`,
          '',
        ].join('\n'),
      ),
    ).toStrictEqual([
      Issue.make({ message: NO_SCHEME, location: null }),
      Issue.make({ message: 'Unable to find a destination', location: null }),
    ])
  })

  it('finds each reason testing failed for, once, as xcodebuild lists them under Testing failed', () => {
    expect(
      findLogErrors(
        [
          'Testing failed:',
          '\tEarly unexpected exit, operation never finished bootstrapping',
          '\tThe test runner hung before establishing connection.',
          '\tEarly unexpected exit, operation never finished bootstrapping',
          '',
          '** TEST FAILED **',
          '',
          'Failing tests:',
          '\tArithmeticTests.testFailsOnPurpose()',
        ].join('\n'),
      ),
    ).toStrictEqual([
      Issue.make({
        message: 'Early unexpected exit, operation never finished bootstrapping',
        location: null,
      }),
      Issue.make({
        message: 'The test runner hung before establishing connection.',
        location: null,
      }),
    ])
  })

  it('finds nothing in a log where xcodebuild printed no error of its own', () => {
    expect(findLogErrors('** BUILD FAILED **\n')).toStrictEqual([])
  })
})
