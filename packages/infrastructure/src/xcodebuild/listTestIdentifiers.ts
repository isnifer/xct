import type TestEnumeration from './TestEnumeration'

type Node = TestEnumeration['values'][number]

/** `Target/Suite/test()` of every test, in the order xcodebuild lists them, each once. */
export default function listTestIdentifiers(enumeration: TestEnumeration): ReadonlyArray<string> {
  const walk = (node: Node, path: ReadonlyArray<string>): ReadonlyArray<string> =>
    node.kind === 'test'
      ? [[...path, node.name].join('/')]
      : (node.children ?? []).flatMap(child =>
          walk(child, node.kind === 'plan' ? path : [...path, node.name]),
        )

  return [...new Set(enumeration.values.flatMap(node => walk(node, [])))]
}
