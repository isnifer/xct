import TestResult from '@xct/domain/entities/TestResult'
import Issue from '@xct/domain/value-objects/Issue'
import SourceLocation from '@xct/domain/value-objects/SourceLocation'
import TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import * as Schema from 'effect/Schema'
import * as SchemaGetter from 'effect/SchemaGetter'
import XcodeTestStatus from '#infrastructure/XcodeTestStatus'

const NodeResult = Schema.Literals([
  'Passed',
  'Failed',
  'Skipped',
  'Expected Failure',
] satisfies ReadonlyArray<keyof typeof XcodeTestStatus>)

type TestNode = {
  readonly nodeType: string
  readonly name: string
  readonly nodeIdentifier?: string
  readonly result?: typeof NodeResult.Type
  readonly durationInSeconds?: number
  readonly sourceLocation?: { readonly filePath: string; readonly lineNumber: number }
  readonly children?: ReadonlyArray<TestNode>
}

const TestNode = Schema.Struct({
  nodeType: Schema.String,
  name: Schema.String,
  nodeIdentifier: Schema.optionalKey(Schema.NonEmptyString),
  result: Schema.optionalKey(NodeResult),
  durationInSeconds: Schema.optionalKey(Schema.Finite),
  sourceLocation: Schema.optionalKey(
    Schema.Struct({ filePath: Schema.String, lineNumber: Schema.Int }),
  ),
  children: Schema.optionalKey(
    Schema.Array(Schema.suspend((): Schema.Codec<TestNode> => TestNode)),
  ),
}).check(
  Schema.makeFilter(
    node =>
      node.nodeType !== 'Test Case' || node.result !== undefined || 'a test case says how it ended',
  ),
)

const isBundle = (node: TestNode) =>
  node.nodeType === 'Unit test bundle' || node.nodeType === 'UI test bundle'

const casesOutsideBundles = (node: TestNode): ReadonlyArray<string> => {
  if (isBundle(node)) {
    return []
  }
  if (node.nodeType === 'Test Case') {
    return [node.name]
  }
  return (node.children ?? []).flatMap(casesOutsideBundles)
}

const failures = (node: TestNode): ReadonlyArray<Issue> =>
  (node.children ?? []).flatMap(child =>
    child.nodeType === 'Failure Message'
      ? [
          Issue.make({
            message: child.name,
            location: child.sourceLocation
              ? SourceLocation.make({
                  file: child.sourceLocation.filePath,
                  line: child.sourceLocation.lineNumber,
                  column: null,
                })
              : null,
          }),
        ]
      : failures(child),
  )

const testCase = (node: TestNode, target: string, result: typeof NodeResult.Type): TestResult => {
  const testStatus = XcodeTestStatus[result]
  const failedAttempts =
    testStatus === 'passed'
      ? (node.children ?? []).filter(
          child => child.nodeType === 'Repetition' && child.result === 'Failed',
        ).length
      : 0

  return TestResult.make({
    id: TestId.fromIdentifier(target, node.nodeIdentifier ?? node.name),
    status: testStatus,
    duration: Duration.seconds(node.durationInSeconds ?? 0),
    issues: testStatus === 'failed' || failedAttempts > 0 ? failures(node) : [],
    failedAttempts,
    attachments: [],
  })
}

const testsIn = (node: TestNode, target: string | null): ReadonlyArray<TestResult> => {
  if (isBundle(node)) {
    return (node.children ?? []).flatMap(child => testsIn(child, node.name))
  }
  if (node.nodeType === 'Test Case' && target !== null && node.result !== undefined) {
    return [testCase(node, target, node.result)]
  }
  return (node.children ?? []).flatMap(child => testsIn(child, target))
}

/**
 * The tests of a result bundle as `xcresulttool get test-results tests` gives them: each test case with its status,
 * its failures and the failed repetitions before a pass. A retry (`-retry-tests-on-failure`) is a repetition, and a
 * parameterized test is one case whatever arguments it ran with.
 */
const TestResults = Schema.Struct({ testNodes: Schema.Array(TestNode) }).pipe(
  Schema.check(
    Schema.makeFilter(({ testNodes }) => {
      const outside = testNodes.flatMap(casesOutsideBundles)
      return outside.length === 0 || `a test case sits outside a test bundle: ${outside.join(', ')}`
    }),
  ),
  Schema.decodeTo(Schema.Array(TestResult), {
    decode: SchemaGetter.transform(({ testNodes }) =>
      testNodes.flatMap(node => testsIn(node, null)),
    ),
    encode: SchemaGetter.forbidden(() => 'xct never writes a result bundle'),
  }),
)

export default TestResults
