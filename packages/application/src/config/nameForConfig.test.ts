import { describe, expect, it } from '@effect/vitest'
import nameForConfig from './nameForConfig'

describe(nameForConfig, () => {
  it.each([
    { text: 'iPhone 18 Pro', taken: [], name: 'iphone-18-pro' },
    { text: 'Apple TV 4K (3rd generation)', taken: [], name: 'apple-tv-4k-3rd-generation' },
    { text: 'AppUITests', taken: [], name: 'appuitests' },
    { text: 'App', taken: ['app'], name: 'app-2' },
    { text: 'App', taken: ['app', 'app-2'], name: 'app-3' },
  ])('names $text $name when $taken are taken', ({ text, taken, name }) => {
    expect(nameForConfig(text, taken)).toBe(name)
  })
})
