import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import RunTestsRequest from '@xct/application/requests/RunTestsRequest'
import RunEvents from '@xct/application/services/RunEvents'
import RunTestsUseCase from '@xct/application/usecases/RunTestsUseCase'
import type RunReport from '@xct/domain/entities/RunReport'
import type RunEvent from '@xct/domain/events/RunEvent'
import type TestAttempt from '@xct/domain/value-objects/TestAttempt'
import TestId from '@xct/domain/value-objects/TestId'
import XctConfigFile from '@xct/infrastructure/config/XctConfigFile'
import LastFailedTestsFile from '@xct/infrastructure/lastFailed/LastFailedTestsFile'
import type ProcessLocks from '@xct/infrastructure/locks/ProcessLocks'
import SimctlSimulatorPool from '@xct/infrastructure/simulators/SimctlSimulatorPool'
import XcodebuildArtifacts from '@xct/infrastructure/xcodebuild/XcodebuildArtifacts'
import XcodebuildSchemeCatalog from '@xct/infrastructure/xcodebuild/XcodebuildSchemeCatalog'
import XcodebuildTestRunner from '@xct/infrastructure/xcodebuild/XcodebuildTestRunner'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import type * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import type * as Path from 'effect/Path'
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Stream from 'effect/Stream'
import filterReportsForFile from '#vitest-xcode/filterReportsForFile'
import inlineXctConfigSource from '#vitest-xcode/inlineXctConfigSource'
import parseSwiftTestFilters from '#vitest-xcode/parseSwiftTestFilters'
import { narrowFiltersByTestName } from '#vitest-xcode/resolveVitestRunOptions'
import type { ResolvedVitestRunOptions } from '#vitest-xcode/resolveVitestRunOptions'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'

export const XCT_CACHES = `${homedir()}/Library/Caches/xct`

export type XcodeRuntime = {
  readonly layer: Layer.Layer<
    ProcessLocks | FileSystem.FileSystem | Path.Path | ChildProcessSpawner
  >
  readonly onStart?: () => void
}

export type FileRunEvent = {
  readonly run: string
  readonly attempt: TestAttempt
}

type ActiveBatch = {
  readonly root: string
  readonly filtersByFile: ReadonlyMap<string, ReadonlyArray<string>>
  readonly remaining: Set<string>
  readonly firstFile: string
  readonly listeners: Set<(event: RunEvent) => void>
  readonly promise: Promise<ReadonlyArray<RunReport>>
  readonly cancel: () => void
}

export type FileRunCallbacks = {
  readonly onDiscovered?: (testIds: ReadonlyArray<TestId>) => void
  readonly onAttempt?: (event: FileRunEvent) => void
}

export type XcodeRunCoordinator = {
  readonly runForFile: (
    root: string,
    filepath: string,
    plannedFiles: ReadonlyArray<string>,
    vitestOptions: ResolvedVitestRunOptions,
    callbacks?: FileRunCallbacks,
  ) => Promise<ReadonlyArray<RunReport>>
  readonly cancel: () => void
}

function makeXctLayer(pluginOptions: XcodePluginOptions, runtime: XcodeRuntime) {
  const configSource =
    pluginOptions.config !== undefined ? inlineXctConfigSource(pluginOptions.config) : XctConfigFile
  return RunTestsUseCase.layer.pipe(
    Layer.provideMerge(RunEvents.layer),
    Layer.provide(
      Layer.mergeAll(
        configSource,
        XcodebuildSchemeCatalog,
        SimctlSimulatorPool,
        Layer.mergeAll(XcodebuildTestRunner, LastFailedTestsFile).pipe(
          Layer.provide(Layer.succeed(XcodebuildArtifacts, { directory: XCT_CACHES })),
        ),
      ).pipe(Layer.provideMerge(runtime.layer)),
    ),
  )
}

/**
 * Coordinates parallel Vitest workers so all planned Swift files in a test run share a single `RunTestsUseCase`
 * execution (one `build-for-testing` and one `test-without-building`), streams live `TestAttempted` events per file,
 * and slices the final results per file.
 */
export default function createXcodeRunCoordinator(
  pluginOptions: XcodePluginOptions,
  runtime: XcodeRuntime,
): XcodeRunCoordinator {
  const xctLayer = makeXctLayer(pluginOptions, runtime)
  let activeBatch: ActiveBatch | null = null

  function startBatch(
    root: string,
    files: ReadonlyArray<string>,
    vitestOptions: ResolvedVitestRunOptions,
  ): ActiveBatch {
    let cancelFn: (() => void) | null = null
    const filtersByFile = new Map<string, ReadonlyArray<string>>()
    const remaining = new Set(files)
    const listeners = new Set<(event: RunEvent) => void>()
    const firstFile = files[0] ?? ''

    const promise = (async () => {
      const entries = await Promise.all(
        files.map(async file => {
          const source = await readFile(file, 'utf8')
          return [file, parseSwiftTestFilters(source)] as const
        }),
      )
      const allFilters: Array<string> = []
      const seen = new Set<string>()
      for (const [file, filters] of entries) {
        filtersByFile.set(file, filters)
        for (const filter of filters) {
          if (!seen.has(filter)) {
            seen.add(filter)
            allFilters.push(filter)
          }
        }
      }
      if (allFilters.length === 0) {
        return []
      }
      const narrowedFilters = vitestOptions.isFiltered
        ? narrowFiltersByTestName(allFilters, vitestOptions.testNamePattern)
        : []
      return Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const useCase = yield* RunTestsUseCase
            const events = yield* RunEvents
            const services = yield* Effect.context()
            const stop = yield* Deferred.make<void>()
            cancelFn = () => {
              Effect.runSyncWith(services)(Deferred.succeed(stop, undefined))
            }
            yield* Stream.runForEach(events.subscribe, event =>
              Effect.sync(() => {
                for (const listener of listeners) {
                  listener(event)
                }
              }),
            ).pipe(Effect.forkScoped)
            try {
              return yield* useCase.execute(
                RunTestsRequest.make({
                  start: root,
                  runs: [...(pluginOptions.runs ?? [])],
                  devices: [...(pluginOptions.devices ?? [])],
                  physical: pluginOptions.physical ?? false,
                  bail: vitestOptions.bail,
                  retry: vitestOptions.retry,
                  repeat: null,
                  iterations: null,
                  coverage: vitestOptions.coverage,
                  lastFailed: false,
                  passWithNoTests: true,
                  updateSnapshots: vitestOptions.updateSnapshots,
                  filters: [...narrowedFilters],
                  enumerateTests: true,
                  xcodebuildArgs: [...(pluginOptions.xcodebuildArgs ?? [])],
                }),
                Deferred.await(stop),
              )
            } finally {
              cancelFn = null
            }
          }),
        ).pipe(Effect.provide(xctLayer)),
      )
    })()

    return {
      root,
      filtersByFile,
      remaining,
      firstFile,
      listeners,
      promise,
      cancel: () => {
        cancelFn?.()
      },
    }
  }

  function parseIdentifier(identifier: string): TestId | null {
    const slash = identifier.indexOf('/')
    if (slash <= 0 || slash === identifier.length - 1) {
      return null
    }
    return TestId.fromIdentifier(identifier.slice(0, slash), identifier.slice(slash + 1))
  }

  function matchesFileAndPattern(
    testId: TestId,
    filterSet: ReadonlySet<string>,
    testNamePattern: RegExp | null,
  ): boolean {
    const topSuite = testId.suite[0]
    const bareName = testId.name.replace(/\([^)]*\)$/, '')
    const matchesFile =
      topSuite !== undefined
        ? filterSet.has(topSuite)
        : filterSet.has(testId.name) || filterSet.has(bareName)
    if (!matchesFile) {
      return false
    }
    if (testNamePattern === null) {
      return true
    }
    const fullDisplay = [...testId.suite, testId.name].join(' ')
    return testNamePattern.test(fullDisplay) || testNamePattern.test(testId.toString())
  }

  return {
    async runForFile(root, filepath, plannedFiles, vitestOptions, callbacks) {
      const files = plannedFiles.includes(filepath) ? plannedFiles : [filepath]
      if (
        activeBatch === null
        || activeBatch.root !== root
        || !activeBatch.remaining.has(filepath)
      ) {
        activeBatch = startBatch(root, files, vitestOptions)
      }
      const batch = activeBatch
      const listener =
        callbacks === undefined
          ? undefined
          : (event: RunEvent) => {
              const fileFilters = batch.filtersByFile.get(filepath)
              if (fileFilters === undefined) {
                return
              }
              const filterSet = new Set(fileFilters)
              if (event._tag === 'TestsDiscovered' && callbacks.onDiscovered !== undefined) {
                const matched = event.identifiers
                  .map(parseIdentifier)
                  .filter(
                    (id): id is TestId =>
                      id !== null
                      && matchesFileAndPattern(id, filterSet, vitestOptions.testNamePattern),
                  )
                if (matched.length > 0) {
                  callbacks.onDiscovered(matched)
                }
                return
              }
              if (
                event._tag === 'TestAttempted'
                && callbacks.onAttempt !== undefined
                && matchesFileAndPattern(event.attempt.id, filterSet, vitestOptions.testNamePattern)
              ) {
                callbacks.onAttempt({ run: event.run, attempt: event.attempt })
              }
            }
      if (listener !== undefined) {
        batch.listeners.add(listener)
      }
      try {
        const reports = await batch.promise
        batch.remaining.delete(filepath)
        if (batch.remaining.size === 0 && activeBatch === batch) {
          activeBatch = null
        }
        const fileFilters = batch.filtersByFile.get(filepath) ?? []
        return filterReportsForFile(
          reports,
          fileFilters,
          filepath === batch.firstFile,
          vitestOptions.testNamePattern,
        )
      } finally {
        if (listener !== undefined) {
          batch.listeners.delete(listener)
        }
      }
    },
    cancel() {
      activeBatch?.cancel()
      activeBatch = null
    },
  }
}
