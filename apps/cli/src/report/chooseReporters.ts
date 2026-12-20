import * as Schema from 'effect/Schema'
import DocumentReporter from './DocumentReporter'
import HumanReporter from './HumanReporter'
import type OutputFile from './OutputFile'

/**
 * The reporters the command line chose, each once: the human ones, `default` when it named none, and the documents, each
 * with the file `--output-file` gives it, null for its file under `.xct/`.
 */
export default function chooseReporters(
  reporters: ReadonlyArray<HumanReporter | DocumentReporter>,
  outputFiles: ReadonlyArray<OutputFile>,
): {
  readonly human: ReadonlyArray<HumanReporter>
  readonly documents: ReadonlyArray<{
    readonly reporter: DocumentReporter
    readonly file: string | null
  }>
} {
  const chosen = [
    ...new Set<HumanReporter | DocumentReporter>(reporters.length === 0 ? ['default'] : reporters),
  ]

  return {
    human: chosen.filter(Schema.is(HumanReporter)),
    documents: chosen.filter(Schema.is(DocumentReporter)).map(reporter => ({
      reporter,
      file: outputFiles.find(([kind]) => kind === reporter)?.[2] ?? null,
    })),
  }
}
