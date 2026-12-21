import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import RunTestsRequest from '@xct/application/requests/RunTestsRequest'
import RunEvents from '@xct/application/services/RunEvents'
import RunTestsUseCase from '@xct/application/usecases/RunTestsUseCase'
import type RunReport from '@xct/domain/entities/RunReport'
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
import filterReportsForFile from '#vitest-xcode/filterReportsForFile'
import inlineXctConfigSource from '#vitest-xcode/inlineXctConfigSource'
import parseSwiftTestFilters from '#vitest-xcode/parseSwiftTestFilters'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'

export const XCT_CACHES = `${homedir()}/Library/Caches/xct`

export type XcodeRuntime = {
  readonly layer: Layer.Layer<
    ProcessLocks | FileSystem.FileSystem | Path.Path | ChildProcessSpawner
  >
  readonly onStart?: () => void
}

type ActiveBatch = {
  readonly root: string
  readonly filtersByFile: ReadonlyMap<string, ReadonlyArray<string>>
  readonly remaining: Set<string>
  readonly firstFile: string
  readonly promise: Promise<ReadonlyArray<RunReport>>
  readonly cancel: () => void
}

export type XcodeRunCoordinator = {
  readonly runForFile: (
    root: string,
    filepath: string,
    plannedFiles: ReadonlyArray<string>,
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
 * execution (one `build-for-testing` and one `test-without-building`), then slices the results per file.
 */
export default function createXcodeRunCoordinator(
  pluginOptions: XcodePluginOptions,
  runtime: XcodeRuntime,
): XcodeRunCoordinator {
  const xctLayer = makeXctLayer(pluginOptions, runtime)
  let activeBatch: ActiveBatch | null = null

  function startBatch(root: string, files: ReadonlyArray<string>): ActiveBatch {
    let cancelFn: (() => void) | null = null
    const filtersByFile = new Map<string, ReadonlyArray<string>>()
    const remaining = new Set(files)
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
      return Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const useCase = yield* RunTestsUseCase
            const services = yield* Effect.context()
            const stop = yield* Deferred.make<void>()
            cancelFn = () => {
              Effect.runSyncWith(services)(Deferred.succeed(stop, undefined))
            }
            try {
              return yield* useCase.execute(
                RunTestsRequest.make({
                  start: root,
                  runs: [...(pluginOptions.runs ?? [])],
                  devices: [...(pluginOptions.devices ?? [])],
                  physical: pluginOptions.physical ?? false,
                  bail: 0,
                  retry: null,
                  repeat: null,
                  iterations: null,
                  coverage: false,
                  lastFailed: false,
                  passWithNoTests: true,
                  updateSnapshots: false,
                  filters: allFilters,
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
      promise,
      cancel: () => {
        cancelFn?.()
      },
    }
  }

  return {
    async runForFile(root, filepath, plannedFiles) {
      const files = plannedFiles.includes(filepath) ? plannedFiles : [filepath]
      if (
        activeBatch === null
        || activeBatch.root !== root
        || !activeBatch.remaining.has(filepath)
      ) {
        activeBatch = startBatch(root, files)
      }
      const batch = activeBatch
      const reports = await batch.promise
      batch.remaining.delete(filepath)
      if (batch.remaining.size === 0 && activeBatch === batch) {
        activeBatch = null
      }
      const fileFilters = batch.filtersByFile.get(filepath) ?? []
      return filterReportsForFile(reports, fileFilters, filepath === batch.firstFile)
    },
    cancel() {
      activeBatch?.cancel()
      activeBatch = null
    },
  }
}
