import Issue from '@xct/domain/value-objects/Issue'

const ERROR_PREFIX = 'xcodebuild: error: '

/** The errors xcodebuild prints itself (a missing scheme, no destination), which its result bundle does not name. */
export default function findLogErrors(log: string) {
  const messages = log
    .split('\n')
    .filter(line => line.startsWith(ERROR_PREFIX))
    .map(line => line.slice(ERROR_PREFIX.length))

  return [...new Set(messages)].map(message => Issue.make({ message, location: null }))
}
