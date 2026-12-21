import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as BunServices from '@effect/platform-bun/BunServices'
import defineConfig from '@xct/application/config/defineConfig'
import RunTestsRequest from '@xct/application/requests/RunTestsRequest'
import RunEvents from '@xct/application/services/RunEvents'
import RunTestsUseCase from '@xct/application/usecases/RunTestsUseCase'
import XctConfigFile from '@xct/infrastructure/config/XctConfigFile'
import LastFailedTestsFile from '@xct/infrastructure/lastFailed/LastFailedTestsFile'
import ProcessLocks from '@xct/infrastructure/locks/ProcessLocks'
import SimctlSimulatorPool from '@xct/infrastructure/simulators/SimctlSimulatorPool'
import XcodebuildArtifacts from '@xct/infrastructure/xcodebuild/XcodebuildArtifacts'
import XcodebuildSchemeCatalog from '@xct/infrastructure/xcodebuild/XcodebuildSchemeCatalog'
import XcodebuildTestRunner from '@xct/infrastructure/xcodebuild/XcodebuildTestRunner'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { createMethodsRPC } from 'vitest/node'
import type { PoolOptions, PoolWorker, WorkerRequest } from 'vitest/node'
import buildVitestFileTask from '#vitest-xcode/buildVitestFileTask'
import parseSwiftTestFilters from '#vitest-xcode/parseSwiftTestFilters'
import type XcodePluginOptions from '#vitest-xcode/XcodePluginOptions'

const XCT_CACHES = `${homedir()}/Library/Caches/xct`

let configPluginRegistered = false

function ensureXctConfigPlugin(): void {
  if (configPluginRegistered || typeof Bun === 'undefined') {
    return
  }
  configPluginRegistered = true
  Bun.plugin({
    name: '@isnifer/xct',
    setup(build) {
      build.module('@isnifer/xct', () => ({ exports: { defineConfig }, loader: 'object' }))
    },
  })
}

const xctLayer = RunTestsUseCase.layer.pipe(
  Layer.provideMerge(RunEvents.layer),
  Layer.provide(
    Layer.mergeAll(
      XctConfigFile,
      XcodebuildSchemeCatalog,
      SimctlSimulatorPool,
      Layer.mergeAll(XcodebuildTestRunner, LastFailedTestsFile).pipe(
        Layer.provide(Layer.succeed(XcodebuildArtifacts, { directory: XCT_CACHES })),
      ),
    ).pipe(
      Layer.provideMerge(ProcessLocks.layer(XCT_CACHES)),
      Layer.provideMerge(BunServices.layer),
    ),
  ),
)

export default function createXcodePoolWorker(
  options: PoolOptions,
  pluginOptions: XcodePluginOptions,
): PoolWorker {
  const emitter = new EventEmitter()
  let cancelCurrent: (() => void) | null = null

  async function executeFiles(
    message: Extract<WorkerRequest, { readonly type: 'run' | 'collect' }>,
  ): Promise<void> {
    const project = options.project
    const rpc = createMethodsRPC(project, { collect: message.type === 'collect' })
    const root = project.config.root

    try {
      for (const spec of message.context.files) {
        const filepath = spec.filepath
        const source = await readFile(filepath, 'utf8')
        const filters = parseSwiftTestFilters(source)

        const reports =
          filters.length === 0
            ? []
            : await Effect.runPromise(
                Effect.scoped(
                  Effect.gen(function* () {
                    const useCase = yield* RunTestsUseCase
                    const services = yield* Effect.context()
                    const stop = yield* Deferred.make<void>()
                    cancelCurrent = () => {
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
                          filters: [...filters],
                          xcodebuildArgs: [...(pluginOptions.xcodebuildArgs ?? [])],
                        }),
                        Deferred.await(stop),
                      )
                    } finally {
                      cancelCurrent = null
                    }
                  }),
                ).pipe(Effect.provide(xctLayer)),
              )

        const { file, packs, events } = buildVitestFileTask({
          filepath,
          root,
          projectName: project.name,
          pool: 'xcode',
          reports,
        })

        rpc.onQueued(file)
        await rpc.onCollected([file])
        await rpc.onTaskUpdate(packs, events)
      }

      emitter.emit('message', { __vitest_worker_response__: true, type: 'testfileFinished' })
    } catch (error) {
      emitter.emit('message', {
        __vitest_worker_response__: true,
        type: 'testfileFinished',
        error,
      })
    }
  }

  return {
    name: 'xcode',
    on(event, callback) {
      emitter.on(event, callback)
    },
    off(event, callback) {
      emitter.off(event, callback)
    },
    deserialize(data) {
      return data
    },
    start() {
      ensureXctConfigPlugin()
      return Promise.resolve()
    },
    stop() {
      cancelCurrent?.()
      cancelCurrent = null
      return Promise.resolve()
    },
    send(message) {
      if (message.type === 'start') {
        emitter.emit('message', { __vitest_worker_response__: true, type: 'started' })
        return
      }
      if (message.type === 'stop') {
        cancelCurrent?.()
        emitter.emit('message', { __vitest_worker_response__: true, type: 'stopped' })
        return
      }
      if (message.type === 'cancel') {
        cancelCurrent?.()
        return
      }
      if (message.type === 'run' || message.type === 'collect') {
        void executeFiles(message)
      }
    },
  }
}
