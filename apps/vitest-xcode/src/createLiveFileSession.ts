import type RunReport from '@xct/domain/entities/RunReport'
import type TestAttempt from '@xct/domain/value-objects/TestAttempt'
import type TestId from '@xct/domain/value-objects/TestId'
import * as Duration from 'effect/Duration'
import { TestRunner } from 'vitest'
import type {
  RunnerTaskEventPack,
  RunnerTaskResultPack,
  RunnerTestCase,
  RunnerTestFile,
  RunnerTestSuite,
  TaskState,
  TestError,
} from 'vitest'
import {
  coverageThresholdError,
  finalizeSuite,
  getOrCreateSuite,
  toAttachmentAnnotation,
  toTestError,
} from '#vitest-xcode/buildVitestFileTask'

export type LiveFileSession = {
  readonly file: RunnerTestFile
  readonly startEvents: Array<RunnerTaskEventPack>
  readonly recordAttempt: (attempt: TestAttempt) => {
    readonly packs: Array<RunnerTaskResultPack>
    readonly events: Array<RunnerTaskEventPack>
  } | null
  readonly finish: (reports: ReadonlyArray<RunReport>) => {
    readonly packs: Array<RunnerTaskResultPack>
    readonly events: Array<RunnerTaskEventPack>
  } | null
}

type CreateLiveFileSessionInput = {
  readonly filepath: string
  readonly root: string
  readonly projectName: string | undefined
  readonly pool: string
  readonly testIds: ReadonlyArray<TestId>
}

function collectSuites(suite: RunnerTestSuite, out: Array<RunnerTestSuite>): void {
  out.push(suite)
  for (const task of suite.tasks) {
    if (task.type === 'suite') {
      collectSuites(task, out)
    }
  }
}

/**
 * Manages a single-`onCollected` Vitest file task populated from `TestsDiscovered`, emitting incremental
 * `onTaskUpdate` packs as `TestAttempt`s finish and reconciling authoritative `.xcresult` errors and attachments at
 * the end of the run.
 */
export default function createLiveFileSession({
  filepath,
  root,
  projectName,
  pool,
  testIds,
}: CreateLiveFileSessionInput): LiveFileSession {
  const file = TestRunner.createFileTask(filepath, root, projectName, pool)
  file.mode = 'run'
  const tasksByTestId = new Map<string, RunnerTestCase>()
  const finishedLive = new Set<string>()

  for (const testId of testIds) {
    let parent: RunnerTestSuite = file
    for (const segment of testId.suite) {
      parent = getOrCreateSuite(parent, file, segment)
    }
    const id = `${parent.id}_${parent.tasks.length}`
    const fullName = `${parent.fullName} > ${testId.name}`
    const task: RunnerTestCase = {
      id,
      type: 'test',
      name: testId.name,
      fullName,
      fullTestName: fullName.slice(file.name.length + 3),
      mode: 'run',
      suite: parent,
      file,
      meta: {},
      timeout: 0,
      annotations: [],
      artifacts: [],
      benchmarks: [],
      context: Object.create(null),
    }
    parent.tasks.push(task)
    tasksByTestId.set(testId.toString(), task)
  }

  const allSuites: Array<RunnerTestSuite> = []
  collectSuites(file, allSuites)
  const startEvents: Array<RunnerTaskEventPack> = allSuites.map(suite => [
    suite.id,
    'suite-prepare',
    undefined,
  ])

  return {
    file,
    startEvents,
    recordAttempt(attempt) {
      const task = tasksByTestId.get(attempt.id.toString())
      if (task === undefined) {
        return null
      }
      const isSkipped = attempt.status === 'skipped'
      const state: TaskState = attempt.status === 'failed' ? 'fail' : isSkipped ? 'skip' : 'pass'
      task.mode = isSkipped ? 'skip' : 'run'
      task.result = { state, duration: Duration.toMillis(attempt.duration) }
      const packs: Array<RunnerTaskResultPack> = [[task.id, task.result, task.meta]]
      if (attempt.status === 'failed') {
        return { packs, events: [[task.id, 'test-prepare', undefined]] }
      }
      finishedLive.add(task.id)
      return {
        packs,
        events: [
          [task.id, 'test-prepare', undefined],
          [task.id, 'test-finished', undefined],
        ],
      }
    },
    finish(reports) {
      if (reports.length > 1) {
        return null
      }
      const [report] = reports
      if (report === undefined) {
        return null
      }
      const packs: Array<RunnerTaskResultPack> = []
      const events: Array<RunnerTaskEventPack> = []

      for (const test of report.tests) {
        const task = tasksByTestId.get(test.id.toString())
        if (task === undefined) {
          return null
        }
        const isSkipped = test.status === 'skipped'
        const state: TaskState = test.status === 'failed' ? 'fail' : isSkipped ? 'skip' : 'pass'
        const errors =
          test.status === 'failed'
            ? test.issues.map(issue => toTestError(issue, root, test.id.name))
            : undefined
        task.mode = isSkipped ? 'skip' : 'run'
        task.annotations = test.attachments.map(toAttachmentAnnotation)
        task.result = {
          state,
          duration: Duration.toMillis(test.duration),
          ...(errors !== undefined && errors.length > 0 ? { errors } : {}),
        }
        packs.push([task.id, task.result, task.meta])
        if (!finishedLive.has(task.id)) {
          events.push(
            [task.id, 'test-prepare', undefined],
            ...task.annotations.map((annotation): RunnerTaskEventPack => [
              task.id,
              'test-annotation',
              { annotation },
            ]),
            [task.id, 'test-finished', undefined],
          )
        }
      }

      const fileErrors: Array<TestError> = report.errors.map(issue =>
        toTestError(issue, root, report.scheme),
      )
      const coverageError = coverageThresholdError(report)
      if (coverageError !== null) {
        fileErrors.push(coverageError)
      }

      const summary = finalizeSuite(file)
      if (fileErrors.length > 0) {
        file.result = { state: 'fail', duration: summary.duration, errors: fileErrors }
      }

      for (const suite of allSuites.toReversed()) {
        packs.push([suite.id, suite.result, suite.meta])
        events.push([suite.id, 'suite-finished', undefined])
      }

      return { packs, events }
    },
  }
}
