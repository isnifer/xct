import { describe, expect, it } from '@effect/vitest'
import chooseReporters from './chooseReporters'

describe(chooseReporters, () => {
  it('chooses the default reporter when the command line names none', () => {
    expect(chooseReporters([], [])).toStrictEqual({ human: ['default'], documents: [] })
  })

  it('chooses no human reporter when the command line names only documents', () => {
    expect(chooseReporters(['json'], [])).toStrictEqual({
      human: [],
      documents: [{ reporter: 'json', file: null }],
    })
  })

  it('chooses a reporter named twice once, and gives each document the file --output-file names for it', () => {
    expect(
      chooseReporters(
        ['verbose', 'junit', 'json', 'verbose', 'junit'],
        [['junit', '=', 'reports/junit.xml']],
      ),
    ).toStrictEqual({
      human: ['verbose'],
      documents: [
        { reporter: 'junit', file: 'reports/junit.xml' },
        { reporter: 'json', file: null },
      ],
    })
  })
})
