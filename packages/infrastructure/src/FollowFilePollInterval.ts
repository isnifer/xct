import * as Context from 'effect/Context'
import * as Duration from 'effect/Duration'

/** How long `followFile` waits at the end of a file before it reads again. */
const FollowFilePollInterval = Context.Reference<Duration.Duration>(
  '@xct/infrastructure/FollowFilePollInterval',
  { defaultValue: () => Duration.millis(100) },
)

export default FollowFilePollInterval
