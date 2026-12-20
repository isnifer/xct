import type RunReport from '@xct/domain/entities/RunReport'
import type RunBuilding from '@xct/domain/events/RunBuilding'
import type RunFinished from '@xct/domain/events/RunFinished'
import type RunsPlanned from '@xct/domain/events/RunsPlanned'
import type RunStarted from '@xct/domain/events/RunStarted'
import type TestAttempted from '@xct/domain/events/TestAttempted'
import type TestStatus from '@xct/domain/value-objects/TestStatus'
import * as Match from 'effect/Match'

const OSC = '\u001B]7501;'
const ST = '\u001B\\'

const report = (state: 'working' | 'done' | 'error' | 'idle', id: string | null, message: string) =>
  `${OSC}${[
    `state=${state}`,
    'app=xct',
    ...(id === null ? [] : [`id=${id}`]),
    `msg=${Buffer.from(message).toString('base64')}`,
  ].join(':')}${ST}`

const countsOf = (failed: number, passed: number) =>
  `${failed > 0 ? `${failed} failed, ` : ''}${passed} passed`

const summaryOf = (reports: ReadonlyArray<RunReport>) =>
  reports.some(run => run.outcome === 'buildFailed')
    ? 'build failed'
    : countsOf(
        reports.reduce((sum, run) => sum + run.count('failed'), 0),
        reports.reduce((sum, run) => sum + run.count('passed'), 0),
      )

const stateOf = (reports: ReadonlyArray<RunReport>) =>
  reports.some(run => run.outcome === 'interrupted')
    ? 'idle'
    : reports.every(run => run.outcome === 'passed')
      ? 'done'
      : 'error'

/**
 * The state of the runs on the terminal's tab, in Rex's Program Status Protocol (OSC 7501,
 * https://www.superlogical.com/rex/docs/build/program-status.md): `working` as a run starts, builds and finishes each
 * test, with the counts so far, a retried test by its last attempt; then `done`, `error`, or `idle` once interrupted.
 * With several devices each device has its own record, `id` its name, and `finish` sets the record without `id` once
 * every run ended.
 */
export default function trackProgramStatus() {
  let several = false
  const runs = new Map<string, { id: string | null; finished: Map<string, TestStatus> }>()
  const started = (run: string) => {
    const state = runs.get(run)
    if (state === undefined) {
      throw new Error(`${run} told its progress before it started`)
    }
    return state
  }

  return {
    follow: (
      event: RunsPlanned | RunStarted | RunBuilding | TestAttempted | RunFinished,
    ): string | null =>
      Match.valueTags(event, {
        RunsPlanned: ({ devices }) => {
          several = devices.length > 1
          return null
        },
        RunStarted: ({ run, device }) => {
          const id = several ? device : null
          runs.set(run, { id, finished: new Map() })
          return report('working', id, `${run}: starting`)
        },
        RunBuilding: ({ run }) => report('working', started(run).id, `${run}: building`),
        TestAttempted: ({ run, attempt }) => {
          const { id, finished } = started(run)
          finished.set(attempt.id.toString(), attempt.status)
          const statuses = [...finished.values()]
          return report(
            'working',
            id,
            `${run}: ${countsOf(
              statuses.filter(status => status === 'failed').length,
              statuses.filter(status => status === 'passed').length,
            )}`,
          )
        },
        RunFinished: ({ report: ended }) =>
          report(stateOf([ended]), started(ended.name).id, `${ended.name}: ${summaryOf([ended])}`),
      }),
    finish: (reports: ReadonlyArray<RunReport>): string | null =>
      reports.length === 0 ? null : report(stateOf(reports), null, summaryOf(reports)),
  }
}
