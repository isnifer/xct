import { stripVTControlCharacters } from 'node:util'
import type RunReport from '@xct/domain/entities/RunReport'
import type Issue from '@xct/domain/value-objects/Issue'
import findHint from './findHint'

/** https://github.com/actions/toolkit/blob/f1d9b4b985e6f0f728b4b766db73498403fd5ca3/packages/core/src/command.ts#L80-L85 */
const escapeData = (text: string) =>
  text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
const escapeProperty = (text: string) =>
  escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C')

/**
 * Each failure of a failed test, and each error no test owns, as an `::error` workflow command GitHub shows on its line
 * of the pull request, as vitest's github-actions reporter writes them: titled with the run, as vitest titles a
 * project, and the test's target, suites and name; the path relative to `workspace` when it is inside; the hint xct has
 * for it after the message.
 */
export default function formatGitHubAnnotations(
  reports: ReadonlyArray<RunReport>,
  workspace: string | null,
): ReadonlyArray<string> {
  const commandOf = (issue: Issue, title: string) => {
    const hint = findHint(issue.message)
    const properties = [
      ...(issue.location === null
        ? []
        : [
            `file=${escapeProperty(
              workspace !== null && issue.location.file.startsWith(`${workspace}/`)
                ? issue.location.file.slice(workspace.length + 1)
                : issue.location.file,
            )}`,
            `line=${issue.location.line}`,
            ...(issue.location.column === null ? [] : [`col=${issue.location.column}`]),
          ]),
      `title=${escapeProperty(title)}`,
    ]
    return `::error ${properties.join(',')}::${escapeData(
      stripVTControlCharacters(issue.message) + (hint === null ? '' : `\n\nhint: ${hint}`),
    )}`
  }

  return reports.flatMap(report => [
    ...report.tests
      .filter(test => test.status === 'failed')
      .flatMap(test =>
        test.issues.map(issue =>
          commandOf(
            issue,
            `[${report.name}] ${[test.id.target, ...test.id.suite, test.id.name].join(' > ')}`,
          ),
        ),
      ),
    ...report.errors.map(error => commandOf(error, `[${report.name}]`)),
  ])
}
