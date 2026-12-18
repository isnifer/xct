import LiveProgressLost from '@xct/domain/events/LiveProgressLost'
import TestAttempt from '@xct/domain/value-objects/TestAttempt'
import type * as Deferred from 'effect/Deferred'
import * as Stream from 'effect/Stream'
import followFile from '#infrastructure/followFile'
import decodeResultStream from '#infrastructure/xcodebuild/decodeResultStream'
import isRecordedSnapshot from '#infrastructure/xcodebuild/isRecordedSnapshot'

/**
 * The attempts of a run as xcodebuild's result stream tells them. An event it cannot read ends them with
 * `LiveProgressLost`: Apple does not document the stream, and the run's results come from its result bundle anyway.
 * A test's failures come in its log section before it finishes: one whose every failure is a snapshot
 * swift-snapshot-testing recorded passed, as in the run's report.
 */
export default function followTestAttempts(stream: string, exited: Deferred.Deferred<void>) {
  return decodeResultStream(followFile(stream, exited)).pipe(
    Stream.mapAccum(
      () => ({
        testOfSection: new Map<string, string>(),
        failures: new Map<string, Array<string>>(),
      }),
      (seen, event) => {
        if (event instanceof TestAttempt) {
          const failures =
            seen.failures.get([...event.id.suite.slice(-1), event.id.name].join('/')) ?? []
          const onlyRecordedSnapshots =
            event.status === 'failed' && failures.length > 0 && failures.every(isRecordedSnapshot)
          return [
            seen,
            [onlyRecordedSnapshots ? TestAttempt.make({ ...event, status: 'passed' }) : event],
          ] as const
        }
        if ('_tag' in event && event._tag === 'LogSectionCreated' && event.test !== null) {
          seen.testOfSection.set(event.section, event.test)
          seen.failures.set(event.test, [])
        }
        if ('_tag' in event && event._tag === 'LogMessageEmitted' && event.testFailure !== null) {
          const test = seen.testOfSection.get(event.section)
          if (test !== undefined) {
            seen.failures.get(test)?.push(event.testFailure)
          }
        }
        return [seen, []] as const
      },
    ),
    Stream.catchTag('SchemaError', error =>
      Stream.make(LiveProgressLost.make({ reason: error.message })),
    ),
  )
}
