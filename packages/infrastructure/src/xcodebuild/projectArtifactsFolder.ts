import * as Hash from 'effect/Hash'

/** The folder of a project's artifacts: the project's folder name, and a hash of its path that keeps apart projects of the same name. */
export default function projectArtifactsFolder(root: string): string {
  return `${root.slice(root.lastIndexOf('/') + 1)}-${Hash.string(root).toString(16)}`
}
