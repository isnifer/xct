import { describe, expect, it } from '@effect/vitest'
import chooseReporters from './chooseReporters'

describe(chooseReporters, () => {
  it('chooses the default reporter when the command line names none', () => {
    expect(chooseReporters([], [], false)).toStrictEqual({
      human: ['default'],
      documents: [],
      githubActions: false,
    })
  })

  it('adds github-actions on GitHub Actions only when the command line names no reporter, as vitest does', () => {
    expect([
      chooseReporters([], [], true).githubActions,
      chooseReporters(['default'], [], true).githubActions,
      chooseReporters(['github-actions'], [], false),
    ]).toStrictEqual([true, false, { human: [], documents: [], githubActions: true }])
  })

  it('chooses no human reporter when the command line names only documents', () => {
    expect(chooseReporters(['json'], [], false)).toStrictEqual({
      human: [],
      documents: [{ reporter: 'json', file: null }],
      githubActions: false,
    })
  })

  it('chooses minimal for agent, once when both are named, as vitest does', () => {
    expect([
      chooseReporters(['agent'], [], false).human,
      chooseReporters(['agent', 'minimal'], [], false).human,
    ]).toStrictEqual([['minimal'], ['minimal']])
  })

  it('chooses a reporter named twice once, and gives each document the file --output-file names for it', () => {
    expect(
      chooseReporters(
        ['verbose', 'junit', 'json', 'verbose', 'junit'],
        [['junit', '=', 'reports/junit.xml']],
        false,
      ),
    ).toStrictEqual({
      human: ['verbose'],
      documents: [
        { reporter: 'junit', file: 'reports/junit.xml' },
        { reporter: 'json', file: null },
      ],
      githubActions: false,
    })
  })
})
