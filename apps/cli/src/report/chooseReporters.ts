import * as Schema from 'effect/Schema'
import DocumentReporter from './DocumentReporter'
import HumanReporter from './HumanReporter'
import type OutputFile from './OutputFile'
import type Reporter from './Reporter'

/**
 * The reporters the command line chose, each once, as vitest chooses them: when it named none, `default`, and
 * `github-actions` on GitHub Actions; `agent` is `minimal`. The documents come with the file `--output-file` gives them,
 * null for their file under `.xct/`.
 */
export default function chooseReporters(
  reporters: ReadonlyArray<Reporter>,
  outputFiles: ReadonlyArray<OutputFile>,
  onGitHubActions: boolean,
): {
  readonly human: ReadonlyArray<HumanReporter>
  readonly documents: ReadonlyArray<{
    readonly reporter: DocumentReporter
    readonly file: string | null
  }>
  readonly githubActions: boolean
} {
  const chosen = [
    ...new Set<Reporter>(
      reporters.length > 0
        ? reporters.map(reporter => (reporter === 'agent' ? 'minimal' : reporter))
        : ['default', ...(onGitHubActions ? (['github-actions'] as const) : [])],
    ),
  ]

  return {
    human: chosen.filter(Schema.is(HumanReporter)),
    documents: chosen.filter(Schema.is(DocumentReporter)).map(reporter => ({
      reporter,
      file: outputFiles.find(([kind]) => kind === reporter)?.[2] ?? null,
    })),
    githubActions: chosen.includes('github-actions'),
  }
}
