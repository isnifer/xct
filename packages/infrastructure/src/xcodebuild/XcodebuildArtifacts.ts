import * as Context from 'effect/Context'

/**
 * Where xct keeps what runs leave, a folder per project: each run's logs, result bundles and attachments, and the build
 * folder the project's runs share. The Swift xct keeps them in `~/Library/Caches/xct`.
 */
export default class XcodebuildArtifacts extends Context.Service<
  XcodebuildArtifacts,
  {
    readonly directory: string
  }
>()('@xct/infrastructure/xcodebuild/XcodebuildArtifacts') {}
