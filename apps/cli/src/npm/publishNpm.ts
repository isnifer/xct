import cli from '../../package.json'

const NPM = `${import.meta.dirname}/../../dist/npm`
const PACKAGES = ['xct-darwin-arm64', 'xct-darwin-x64', 'xct', 'vitest-xcode'] as const
const tag = cli.version.includes('-') ? 'next' : 'latest'

for (const name of PACKAGES) {
  const { exitCode } = Bun.spawnSync(
    ['bun', 'publish', '--access', 'public', '--tag', tag, ...Bun.argv.slice(2)],
    { cwd: `${NPM}/${name}`, stdio: ['inherit', 'inherit', 'inherit'] },
  )
  if (exitCode !== 0) {
    process.exit(exitCode)
  }
}
