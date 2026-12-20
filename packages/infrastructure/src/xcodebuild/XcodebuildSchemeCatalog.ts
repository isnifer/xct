import SchemesUnreadable from '@xct/application/errors/SchemesUnreadable'
import SchemeCatalog from '@xct/application/ports/SchemeCatalog'
import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as Path from 'effect/Path'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Schema from 'effect/Schema'
import captureCommand from '#infrastructure/process/captureCommand'
import findLogErrors from '#infrastructure/xcodebuild/findLogErrors'

/** Folders of build output and dependencies, never where a project's own tests are. */
const SKIPPED_FOLDERS = new Set(['Pods', 'DerivedData', 'node_modules', 'Carthage'])
const DEEPEST_LEVEL = 2
type Found = { readonly kind: 'package' | 'project' | 'workspace'; readonly path: string }
const Schemes = Schema.Struct({ schemes: Schema.Array(Schema.String) })
const decodeList = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Union([Schema.Struct({ project: Schemes }), Schema.Struct({ workspace: Schemes })]),
  ),
)

/**
 * The schemes `xcodebuild -list -json` finds, of the one project or workspace it opens; the projects, workspaces and
 * packages found by their names, outside folders whose name has a dot and folders of build output.
 */
const XcodebuildSchemeCatalog = Layer.effect(
  SchemeCatalog,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner
    const fileSystem = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const visit = (
      absolute: string,
      relative: string,
      depth: number,
    ): Effect.Effect<ReadonlyArray<Found>> =>
      Effect.gen(function* () {
        const names = (yield* fileSystem.readDirectory(absolute).pipe(Effect.orDie)).toSorted()
        const pathOf = (name: string) => (relative === '.' ? name : `${relative}/${name}`)
        const here: ReadonlyArray<Found> = [
          ...(names.includes('Package.swift')
            ? [{ kind: 'package' as const, path: relative }]
            : []),
          ...names.flatMap((name): ReadonlyArray<Found> =>
            name.endsWith('.xcworkspace')
              ? [{ kind: 'workspace', path: pathOf(name) }]
              : name.endsWith('.xcodeproj')
                ? [{ kind: 'project', path: pathOf(name) }]
                : [],
          ),
        ]
        if (depth === DEEPEST_LEVEL) {
          return here
        }
        const below = yield* Effect.forEach(
          names.filter(name => !name.includes('.') && !SKIPPED_FOLDERS.has(name)),
          name =>
            Effect.gen(function* () {
              const child = path.join(absolute, name)
              const { type } = yield* fileSystem.stat(child).pipe(Effect.orDie)
              return type === 'Directory' ? yield* visit(child, pathOf(name), depth + 1) : []
            }),
          { concurrency: 1 },
        )
        return [...here, ...below.flat()]
      })

    return SchemeCatalog.of({
      containers: directory => visit(directory, '.', 0),
      list: Effect.fn('XcodebuildSchemeCatalog.list')(function* (
        directory: string,
        container: XcodeContainer | null,
      ) {
        const { stdout, stderr, exitCode } = yield* captureCommand(
          ChildProcess.make(
            'xcodebuild',
            [
              '-list',
              '-json',
              ...(container === null
                ? []
                : Match.valueTags(container, {
                    Project: project => ['-project', project.path],
                    Workspace: workspace => ['-workspace', workspace.path],
                  })),
            ],
            { cwd: directory },
          ),
        ).pipe(Effect.provideService(ChildProcessSpawner, spawner), Effect.orDie)

        if (exitCode !== 0) {
          return yield* new SchemesUnreadable({
            directory,
            reason:
              findLogErrors(stderr)
                .map(issue => issue.message)
                .join('; ') || `xcodebuild -list exited with ${exitCode}`,
          })
        }
        const list = yield* decodeList(stdout).pipe(Effect.orDie)
        return 'project' in list ? list.project.schemes : list.workspace.schemes
      }),
    })
  }),
)

export default XcodebuildSchemeCatalog
