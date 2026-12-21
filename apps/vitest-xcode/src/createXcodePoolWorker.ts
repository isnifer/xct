import { EventEmitter } from 'node:events'
import { TestRunner } from 'vitest'
import { createMethodsRPC } from 'vitest/node'
import type { PoolOptions, PoolWorker, WorkerRequest } from 'vitest/node'
import buildVitestFileTask from '#vitest-xcode/buildVitestFileTask'
import createLiveFileSession from '#vitest-xcode/createLiveFileSession'
import type { LiveFileSession } from '#vitest-xcode/createLiveFileSession'
import type { XcodeRunCoordinator, XcodeRuntime } from '#vitest-xcode/createXcodeRunCoordinator'
import resolveVitestRunOptions from '#vitest-xcode/resolveVitestRunOptions'

export default function createXcodePoolWorker(
  options: PoolOptions,
  coordinator: XcodeRunCoordinator,
  runtime: XcodeRuntime,
): PoolWorker {
  const emitter = new EventEmitter()

  async function executeFiles(
    message: Extract<WorkerRequest, { readonly type: 'run' | 'collect' }>,
  ): Promise<void> {
    const project = options.project
    const rpc = createMethodsRPC(project, { collect: message.type === 'collect' })
    const root = project.config.root
    const plannedFiles = project.vitest.state.getPaths().filter(file => file.endsWith('.swift'))
    const { testFiles: allProjectFiles } = await project.globTestFiles()
    const vitestOptions = resolveVitestRunOptions({
      bail: project.vitest.config.bail,
      retry: project.config.retry,
      updateSnapshot: project.vitest.config.snapshotOptions.updateSnapshot,
      testNamePattern: project.vitest.config.testNamePattern,
      coverage: project.vitest.config.coverage.enabled,
      isFiltered: plannedFiles.length < allProjectFiles.length,
    })

    try {
      for (const spec of message.context.files) {
        const filepath = spec.filepath
        rpc.onQueued(TestRunner.createFileTask(filepath, root, project.name, 'xcode'))

        const session: { current: LiveFileSession | null } = { current: null }
        let rpcQueue = Promise.resolve()

        const reports = await coordinator.runForFile(root, filepath, plannedFiles, vitestOptions, {
          onDiscovered(testIds) {
            if (session.current !== null) {
              return
            }
            const created = createLiveFileSession({
              filepath,
              root,
              projectName: project.name,
              pool: 'xcode',
              testIds,
            })
            session.current = created
            rpcQueue = rpcQueue.then(async () => {
              await rpc.onCollected([created.file])
              await rpc.onTaskUpdate([], created.startEvents)
            })
          },
          onAttempt({ attempt }) {
            const active = session.current
            if (active === null) {
              return
            }
            const update = active.recordAttempt(attempt)
            if (update === null) {
              return
            }
            rpcQueue = rpcQueue.then(() => rpc.onTaskUpdate(update.packs, update.events))
          },
        })

        await rpcQueue

        const finalized = session.current?.finish(reports) ?? null
        if (finalized !== null) {
          await rpc.onTaskUpdate(finalized.packs, finalized.events)
        } else {
          const { file, packs, events } = buildVitestFileTask({
            filepath,
            root,
            projectName: project.name,
            pool: 'xcode',
            reports,
          })
          await rpc.onCollected([file])
          await rpc.onTaskUpdate(packs, events)
        }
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
      runtime.onStart?.()
      return Promise.resolve()
    },
    stop() {
      return Promise.resolve()
    },
    send(message) {
      if (message.type === 'start') {
        emitter.emit('message', { __vitest_worker_response__: true, type: 'started' })
        return
      }
      if (message.type === 'stop') {
        emitter.emit('message', { __vitest_worker_response__: true, type: 'stopped' })
        return
      }
      if (message.type === 'cancel') {
        coordinator.cancel()
        return
      }
      if (message.type === 'run' || message.type === 'collect') {
        void executeFiles(message)
      }
    },
  }
}
