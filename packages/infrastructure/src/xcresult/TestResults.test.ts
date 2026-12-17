import * as BunFileSystem from '@effect/platform-bun/BunFileSystem'
import { expect, layer } from '@effect/vitest'
import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Schema from 'effect/Schema'
import TestResults from './TestResults'

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(TestResults))
const recorded = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem

  return decode(
    yield* fileSystem.readFileString(`${import.meta.dirname}/../../fixtures/test-results.json`),
  )
})
const inOneCase = (testCase: object) =>
  JSON.stringify({
    testNodes: [
      {
        nodeType: 'Test Plan',
        name: 'Sample',
        result: 'Passed',
        children: [
          {
            nodeType: 'Unit test bundle',
            name: 'SampleTests',
            result: 'Passed',
            children: [
              {
                nodeType: 'Test Suite',
                name: 'FlakyTests',
                result: 'Passed',
                children: [testCase],
              },
            ],
          },
        ],
      },
    ],
  })

layer(BunFileSystem.layer)('the tests of a result bundle', it => {
  it.effect('reads every test case of a recorded run once, a parameterized one included', () =>
    Effect.gen(function* () {
      const tests = yield* recorded

      expect(tests.map(test => `${test.id.toString()} ${test.status}`)).toStrictEqual([
        'SampleTests/ArithmeticTests/testAdds() passed',
        'SampleTests/ArithmeticTests/testFailsOnPurpose() failed',
        'SampleTests/ArithmeticTests/testSkips() skipped',
        'SampleTests/ArithmeticTests/testTakesTime() passed',
        'SampleTests/Addition/Nested/addsNegative() passed',
        'SampleTests/Addition/disabled() skipped',
        'SampleTests/Addition/addsArguments(value:) passed',
        'SampleTests/Addition/failsOnPurpose() failed',
        'SampleTests/Addition/addsZero() passed',
      ])
    }),
  )

  it.effect('gives a failed test its failure messages with the file and line they point at', () =>
    Effect.gen(function* () {
      const tests = yield* recorded

      expect(tests[7]).toStrictEqual(
        TestResult.make({
          id: TestId.fromIdentifier('SampleTests', 'Addition/failsOnPurpose()'),
          status: 'failed',
          duration: Duration.seconds(0.002089977264404297),
          issues: [
            Issue.make({
              message: 'Expectation failed: Sample.add(1, 1) == 3\nSample.add(1, 1) → 2',
              location: SourceLocation.make({
                file: '/work/Sample/Tests/SampleTests/SwiftTestingTests.swift',
                line: 8,
                column: null,
              }),
            }),
          ],
          failedAttempts: 0,
          attachments: [],
        }),
      )
    }),
  )

  it.effect('takes a test that was skipped before it ran as taking no time', () =>
    Effect.gen(function* () {
      const tests = yield* recorded

      expect(tests[5]?.duration).toStrictEqual(Duration.zero)
    }),
  )

  it('reads a test that passed on a retry as flaky, with the failures of the runs before', () => {
    const [test] = decode(
      inOneCase({
        nodeType: 'Test Case',
        name: 'testPassesOnRetry()',
        nodeIdentifier: 'FlakyTests/testPassesOnRetry()',
        result: 'Passed',
        durationInSeconds: 0.26,
        children: [
          {
            nodeType: 'Repetition',
            name: 'First Run',
            result: 'Failed',
            children: [
              { nodeType: 'Failure Message', name: 'fails the first time', result: 'Failed' },
            ],
          },
          { nodeType: 'Repetition', name: 'Retry 1', result: 'Passed' },
        ],
      }),
    )

    expect([
      test?.isFlaky,
      test?.failedAttempts,
      test?.issues.map(issue => issue.message),
    ]).toStrictEqual([true, 1, ['fails the first time']])
  })

  it('reads an expected failure apart from a pass and a failure', () => {
    const [test] = decode(
      inOneCase({
        nodeType: 'Test Case',
        name: 'testKnownBug()',
        nodeIdentifier: 'FlakyTests/testKnownBug()',
        result: 'Expected Failure',
        durationInSeconds: 0.01,
        children: [{ nodeType: 'Failure Message', name: 'the known bug' }],
      }),
    )

    expect([test?.status, test?.issues]).toStrictEqual(['expectedFailure', []])
  })

  it('refuses a test case that does not say how it ended', () => {
    expect(() =>
      decode(
        inOneCase({ nodeType: 'Test Case', name: 'testAdds()', nodeIdentifier: 'A/testAdds()' }),
      ),
    ).toThrow('a test case says how it ended')
  })

  it('refuses a test case outside any test bundle, whose target it cannot tell', () => {
    expect(() =>
      decode(
        JSON.stringify({
          testNodes: [{ nodeType: 'Test Case', name: 'testAdds()', result: 'Passed' }],
        }),
      ),
    ).toThrow('a test case sits outside a test bundle: testAdds()')
  })

  it('refuses a result it does not know', () => {
    expect(() =>
      decode(
        inOneCase({
          nodeType: 'Test Case',
          name: 'testAdds()',
          nodeIdentifier: 'A/testAdds()',
          result: 'Flaked',
        }),
      ),
    ).toThrow(
      'Expected "Passed" | "Failed" | "Skipped" | "Expected Failure"\n  at ["testNodes"][0]["children"][0]["children"][0]["children"][0]["result"]',
    )
  })
})
