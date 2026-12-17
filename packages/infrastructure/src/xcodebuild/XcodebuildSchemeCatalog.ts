import SchemesUnreadable from '@xct/application/errors/SchemesUnreadable'
import SchemeCatalog from '@xct/application/ports/SchemeCatalog'
import type XcodeContainer from '@xct/domain/value-objects/XcodeContainer'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Match from 'effect/Match'
import * as ChildProcess from 'effect/process/ChildProcess'
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import findLogErrors from '#infrastructure/xcodebuild/findLogErrors'

const Schemes = Schema.Struct({ schemes: Schema.Array(Schema.String) })
const decodeList = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Union([Schema.Struct({ project: Schemes }), Schema.Struct({ workspace: Schemes })]),
  ),
)

/** The schemes `xcodebuild -list -json` finds, of the one project or workspace it opens. */
const XcodebuildSchemeCatalog = Layer.effect(
  SchemeCatalog,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner

    return SchemeCatalog.of({
      list: Effect.fn('XcodebuildSchemeCatalog.list')(function* (
        directory: string,
        container: XcodeContainer | null,
      ) {
        const [stdout, stderr, exitCode] = yield* Effect.scoped(
          Effect.gen(function* () {
            const handle = yield* spawner.spawn(
              ChildProcess.make(
                'xcodebuild',
                [
                  '-list',
                  '-json',
                  ...(container === null
                    ? []
                    : Match.valueTags(container, {
                        Project: ({ path }) => ['-project', path],
                        Workspace: ({ path }) => ['-workspace', path],
                      })),
                ],
                { cwd: directory },
              ),
            )
            return yield* Effect.all(
              [
                Stream.mkString(Stream.decodeText(handle.stdout)),
                Stream.mkString(Stream.decodeText(handle.stderr)),
                handle.exitCode,
              ],
              { concurrency: 'unbounded' },
            )
          }),
        ).pipe(Effect.orDie)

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
