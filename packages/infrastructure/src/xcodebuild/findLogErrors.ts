import Issue from '@xct/domain/value-objects/Issue'

const ERROR_PREFIX = 'xcodebuild: error: '
const TESTING_FAILED = 'Testing failed:'

/**
 * The errors xcodebuild prints itself, which its result bundle does not name: its own errors (a missing scheme, no
 * destination) and the reasons it lists under `Testing failed:` (a test runner that crashed before any test ran).
 */
export default function findLogErrors(log: string) {
  const messages: Array<string> = []
  let inTestingFailed = false
  for (const line of log.split('\n')) {
    const isReason: boolean = inTestingFailed && line.startsWith('\t')
    if (line.startsWith(ERROR_PREFIX)) {
      messages.push(line.slice(ERROR_PREFIX.length))
    }
    if (isReason) {
      messages.push(line.trim())
    }
    inTestingFailed = line === TESTING_FAILED || isReason
  }

  return [...new Set(messages)].map(message => Issue.make({ message, location: null }))
}
