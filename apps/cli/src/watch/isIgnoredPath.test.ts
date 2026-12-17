import { describe, expect, it } from '@effect/vitest'
import isIgnoredPath from './isIgnoredPath'

describe(isIgnoredPath, () => {
  it.each([
    { path: 'Sources/App/CounterView.swift', ignored: false },
    { path: 'xct.config.ts', ignored: false },
    { path: '.git/index', ignored: true },
    { path: 'Sources/.DS_Store', ignored: true },
    { path: 'DerivedData/Build/Products/Debug/App.app', ignored: true },
    { path: 'build/App.xctestrun', ignored: true },
    {
      path: 'App.xcodeproj/xcuserdata/me.xcuserdatad/UserInterfaceState.xcuserstate',
      ignored: true,
    },
    { path: 'Results/test.xcresult/Info.plist', ignored: true },
  ])('ignores $path: $ignored', ({ path, ignored }) => {
    expect(isIgnoredPath(path)).toBe(ignored)
  })
})
