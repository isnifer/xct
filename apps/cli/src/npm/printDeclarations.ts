import { fileURLToPath } from 'node:url'
import { API, NodeBuilderFlags, SignatureKind } from 'typescript/unstable/async'

const DEFINE_CONFIG = fileURLToPath(import.meta.resolve('@xct/application/config/defineConfig'))

/**
 * `index.d.ts` of the npm package: `defineConfig` with the configuration it takes printed out in full, so a project
 * gets the types of the Schema without installing effect.
 */
export default async function printDeclarations() {
  const typescript = new API({ cwd: import.meta.dirname })
  try {
    const snapshot = await typescript.updateSnapshot({ openFiles: [DEFINE_CONFIG] })
    const project = await snapshot.getDefaultProjectForFile(DEFINE_CONFIG)
    const sourceFile = await project?.program.getSourceFile(DEFINE_CONFIG)
    if (project === undefined || sourceFile === undefined) {
      throw new Error(`TypeScript found no project for ${DEFINE_CONFIG}`)
    }
    const { checker } = project
    const exports = await (await checker.getSymbolAtLocation(sourceFile))?.getExports()
    const defineConfig = [...(exports?.values() ?? [])].find(({ name }) => name === 'default')
    const type = defineConfig && (await checker.getTypeOfSymbol(defineConfig))
    const [signature] = type ? await checker.getSignaturesOfType(type, SignatureKind.Call) : []
    const config = signature && (await checker.getParameterType(signature, 0))
    if (defineConfig === undefined || config === undefined) {
      throw new Error(`TypeScript found no defineConfig(config) in ${DEFINE_CONFIG}`)
    }
    const configType = await checker.typeToTypeNode(
      config,
      undefined,
      NodeBuilderFlags.NoTruncation,
    )
    if (configType === undefined) {
      throw new Error(
        `TypeScript cannot print the configuration defineConfig takes in ${DEFINE_CONFIG}`,
      )
    }
    const documentation = await defineConfig.getDocumentationComment(checker)
    return `type XctConfig = ${await project.emitter.printNode(configType)}\n\n/** ${documentation} */\nexport declare function defineConfig(config: XctConfig): XctConfig\n`
  } finally {
    await typescript.close()
  }
}
