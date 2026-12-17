import { describe, expect, it } from '@effect/vitest'
import projectArtifactsFolder from './projectArtifactsFolder'

describe(projectArtifactsFolder, () => {
  it('names the folder after the project, the same each time, apart from a project of the same name elsewhere', () => {
    const app = projectArtifactsFolder('/Users/someone/www/App')

    expect([
      app.startsWith('App-'),
      projectArtifactsFolder('/Users/someone/www/App') === app,
      projectArtifactsFolder('/Users/someone/old/App') === app,
    ]).toStrictEqual([true, true, false])
  })
})
