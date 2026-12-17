/**
 * A change `xct watch` does not run the tests again for, by its path inside the watched folder: hidden files and
 * folders, build output, Xcode's user state and result bundles, so that a run does not start the next one.
 */
export default function isIgnoredPath(path: string): boolean {
  return path
    .split('/')
    .some(
      part =>
        part.startsWith('.')
        || part === 'DerivedData'
        || part === 'build'
        || part === 'xcuserdata'
        || part.endsWith('.xcresult'),
    )
}
