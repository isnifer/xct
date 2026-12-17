import * as Context from 'effect/Context'

/** Where xct keeps what each run leaves: its logs, result bundles and attachments, and the build folder they share. */
export default class XcodebuildArtifacts extends Context.Service<
  XcodebuildArtifacts,
  {
    readonly directory: string
  }
>()('@xct/infrastructure/xcodebuild/XcodebuildArtifacts') {}
