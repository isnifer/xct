import { basename, extname, resolve } from 'node:path'
import type RunReport from '@xct/domain/entities/RunReport'
import type TestResult from '@xct/domain/entities/TestResult'
import type Issue from '@xct/domain/value-objects/Issue'
import * as Duration from 'effect/Duration'
import { TestRunner } from 'vitest'
import type {
  RunnerTaskEventPack,
  RunnerTaskResultPack,
  RunnerTestCase,
  RunnerTestFile,
  RunnerTestSuite,
  TaskState,
  TestAnnotation,
  TestError,
} from 'vitest'

type BuildVitestFileTaskInput = {
  readonly filepath: string
  readonly root: string
  readonly projectName: string | undefined
  readonly pool: string
  readonly reports: ReadonlyArray<RunReport>
}

export type BuiltVitestFileTask = {
  readonly file: RunnerTestFile
  readonly packs: Array<RunnerTaskResultPack>
  readonly events: Array<RunnerTaskEventPack>
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.heic': 'image/heic',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.ips': 'text/plain',
  '.crash': 'text/plain',
}

export function toAttachmentAnnotation(filePath: string): TestAnnotation {
  const extension = extname(filePath).toLowerCase()
  return {
    type: 'attachment',
    message: basename(filePath),
    attachment: {
      path: filePath,
      contentType: CONTENT_TYPES[extension] ?? 'application/octet-stream',
    },
  }
}

export function toTestError(issue: Issue, root: string, method: string): TestError {
  if (issue.location === null) {
    return {
      name: 'XcodeTestFailure',
      message: issue.message,
    }
  }
  const file = resolve(root, issue.location.file)
  const line = issue.location.line
  const column = issue.location.column ?? 1
  return {
    name: 'XcodeTestFailure',
    message: issue.message,
    stack: `${issue.message}\n    at ${method} (${file}:${line}:${column})`,
    stacks: [{ file, line, column, method }],
  }
}

export function coverageThresholdError(report: RunReport): TestError | null {
  if (report.coverage?.isBelowThreshold !== true) {
    return null
  }
  const { all, threshold } = report.coverage
  return {
    name: 'XcodeCoverageThresholdError',
    message: `Line coverage ${all.percent.toFixed(2)}% is below threshold ${threshold?.lines ?? 0}% (${all.coveredLines}/${all.executableLines} lines)`,
  }
}

export function getOrCreateSuite(
  parent: RunnerTestSuite,
  file: RunnerTestFile,
  name: string,
): RunnerTestSuite {
  const existing = parent.tasks.find(
    (task): task is RunnerTestSuite => task.type === 'suite' && task.name === name,
  )
  if (existing !== undefined) {
    return existing
  }
  const id = `${parent.id}_${parent.tasks.length}`
  const suite: RunnerTestSuite = {
    id,
    type: 'suite',
    name,
    fullName: `${parent.fullName} > ${name}`,
    mode: 'run',
    suite: parent,
    file,
    tasks: [],
    meta: {},
  }
  parent.tasks.push(suite)
  return suite
}

function addTest(
  parent: RunnerTestSuite,
  file: RunnerTestFile,
  test: TestResult,
  root: string,
): void {
  const id = `${parent.id}_${parent.tasks.length}`
  const isSkipped = test.status === 'skipped'
  const state: TaskState = test.status === 'failed' ? 'fail' : isSkipped ? 'skip' : 'pass'
  const errors =
    test.status === 'failed'
      ? test.issues.map(issue => toTestError(issue, root, test.id.name))
      : undefined
  const duration = Duration.toMillis(test.duration)
  const fullName = `${parent.fullName} > ${test.id.name}`
  const task: RunnerTestCase = {
    id,
    type: 'test',
    name: test.id.name,
    fullName,
    fullTestName: fullName.slice(file.name.length + 3),
    mode: isSkipped ? 'skip' : 'run',
    suite: parent,
    file,
    meta: {},
    timeout: 0,
    annotations: test.attachments.map(toAttachmentAnnotation),
    artifacts: [],
    benchmarks: [],
    context: Object.create(null),
    result: {
      state,
      duration,
      ...(errors !== undefined && errors.length > 0 ? { errors } : {}),
    },
  }
  parent.tasks.push(task)
}

export function finalizeSuite(suite: RunnerTestSuite): {
  readonly state: TaskState
  readonly duration: number
} {
  let failed = false
  let hasNonSkipped = false
  let duration = 0

  for (const task of suite.tasks) {
    if (task.type === 'suite') {
      const child = finalizeSuite(task)
      duration += child.duration
      if (child.state === 'fail') {
        failed = true
      }
      if (child.state !== 'skip') {
        hasNonSkipped = true
      }
    } else {
      const taskState = task.result?.state ?? 'pass'
      duration += task.result?.duration ?? 0
      if (taskState === 'fail') {
        failed = true
      }
      if (taskState !== 'skip') {
        hasNonSkipped = true
      }
    }
  }

  const state: TaskState = failed
    ? 'fail'
    : suite.tasks.length > 0 && !hasNonSkipped
      ? 'skip'
      : 'pass'

  suite.result = { state, duration }
  return { state, duration }
}

function collectEvents(
  suite: RunnerTestSuite,
  packs: Array<RunnerTaskResultPack>,
  events: Array<RunnerTaskEventPack>,
): void {
  packs.push([suite.id, suite.result, suite.meta])
  events.push([suite.id, 'suite-prepare', undefined])
  for (const task of suite.tasks) {
    if (task.type === 'suite') {
      collectEvents(task, packs, events)
    } else {
      packs.push([task.id, task.result, task.meta])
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
  events.push([suite.id, 'suite-finished', undefined])
}

/** Converts xct `RunReport`s for a Swift test file into a Vitest `File` task tree and RPC event packs. */
export default function buildVitestFileTask({
  filepath,
  root,
  projectName,
  pool,
  reports,
}: BuildVitestFileTaskInput): BuiltVitestFileTask {
  const file = TestRunner.createFileTask(filepath, root, projectName, pool)
  file.mode = 'run'
  const fileErrors: Array<TestError> = []

  for (const report of reports) {
    const container =
      reports.length > 1
        ? getOrCreateSuite(file, file, `${report.name} · ${report.destination}`)
        : file

    for (const issue of report.errors) {
      fileErrors.push(toTestError(issue, root, report.scheme))
    }

    const coverageError = coverageThresholdError(report)
    if (coverageError !== null) {
      fileErrors.push(coverageError)
    }

    for (const test of report.tests) {
      let parent: RunnerTestSuite = container
      for (const segment of test.id.suite) {
        parent = getOrCreateSuite(parent, file, segment)
      }
      addTest(parent, file, test, root)
    }
  }

  const summary = finalizeSuite(file)
  if (fileErrors.length > 0) {
    file.result = {
      state: 'fail',
      duration: summary.duration,
      errors: fileErrors,
    }
  }

  const packs: Array<RunnerTaskResultPack> = []
  const events: Array<RunnerTaskEventPack> = []
  collectEvents(file, packs, events)

  return { file, packs, events }
}
