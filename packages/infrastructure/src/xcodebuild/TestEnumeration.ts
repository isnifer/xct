import * as Schema from 'effect/Schema'

type Node = {
  readonly kind: string
  readonly name: string
  readonly children?: ReadonlyArray<Node>
}
const Node: Schema.Codec<Node> = Schema.Struct({
  kind: Schema.String,
  name: Schema.String,
  children: Schema.optionalKey(Schema.Array(Schema.suspend(() => Node))),
})

/**
 * The tests of a built scheme, as `xcodebuild test-without-building -enumerate-tests -test-enumeration-format json`
 * writes them: plan, target, class or suite (nested), test. A runner that dies while listing leaves a target with no
 * tests and says why in `errors`.
 */
const TestEnumeration = Schema.Struct({
  values: Schema.Array(Node),
  errors: Schema.optionalKey(Schema.Array(Schema.String)),
})
type TestEnumeration = typeof TestEnumeration.Type

export default TestEnumeration
