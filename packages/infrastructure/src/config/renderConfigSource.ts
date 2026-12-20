import type XctConfig from '@xct/application/config/XctConfig'

/** Past this many characters a value is written over several lines, as the formatter of the README's examples does. */
const LINE_WIDTH = 100
const INDENT = '  '

type Value = string | number | boolean | ReadonlyArray<Value> | { readonly [key: string]: Value }

const render = (value: Value, indent: string, lead: number): string => {
  if (typeof value === 'string') {
    return `'${value.replaceAll('\\', String.raw`\\`).replaceAll("'", String.raw`\'`)}'`
  }
  if (typeof value !== 'object') {
    return String(value)
  }
  const inner = `${indent}${INDENT}`
  const entries = Array.isArray(value)
    ? value.map(item => ({ key: null, item }))
    : Object.entries(value).map(([key, item]) => ({
        key: /^[A-Za-z_$][\w$]*$/.test(key) ? key : render(key, '', 0),
        item,
      }))
  const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}']
  const items = entries.map(({ key, item }) => {
    const label = key === null ? '' : `${key}: `
    return `${label}${render(item, inner, inner.length + label.length)}`
  })
  const flat =
    items.length === 0
      ? `${open}${close}`
      : Array.isArray(value)
        ? `[${items.join(', ')}]`
        : `{ ${items.join(', ')} }`

  const expanded =
    indent === ''
    || (Array.isArray(value)
      && value.some(item => typeof item === 'object' && !Array.isArray(item)))

  return !expanded && lead + flat.length + ','.length <= LINE_WIDTH && !flat.includes('\n')
    ? flat
    : `${open}\n${items.map(item => `${inner}${item},`).join('\n')}\n${indent}${close}`
}

/** `xct.config.ts` for a configuration: its default export through `defineConfig`, written as the README writes one. */
export default function renderConfigSource(config: typeof XctConfig.Encoded): string {
  return `import { defineConfig } from '@isnifer/xct'\n\nexport default defineConfig(${render(config, '', 0)})\n`
}
