import * as Context from 'effect/Context'

/** Where xcodebuild runs (the folder of the package, project or workspace) and where xct keeps what each run leaves. */
export default class XcodebuildProject extends Context.Service<
  XcodebuildProject,
  {
    readonly directory: string
    readonly artifacts: string
  }
>()('@xct/infrastructure/xcodebuild/XcodebuildProject') {}
