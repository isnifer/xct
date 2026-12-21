/**
 * Releases `@isnifer/xct` and `@isnifer/vitest-xcode` in lockstep:
 * bumps both `package.json` files and `README.md`, refreshes `bun.lock`, runs all checks and integration tests,
 * commits and tags `v<version>`, pushes to `origin`, creates the GitHub release, and publishes all npm packages.
 *
 * Usage: `bun run release <patch|minor|major|X.Y.Z> [--dry-run]`
 */
import cliPackage from '../apps/cli/package.json' with { type: 'json' }

const REPO_ROOT = `${import.meta.dirname}/..`
const CLI_PACKAGE = `${REPO_ROOT}/apps/cli/package.json`
const VITEST_PACKAGE = `${REPO_ROOT}/apps/vitest-xcode/package.json`
const README = `${REPO_ROOT}/README.md`
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/

function resolveNextVersion(current: string, target: string): string {
  if (target === 'patch' || target === 'minor' || target === 'major') {
    const match = SEMVER.exec(current)
    if (match === null) {
      throw new Error(`Current version "${current}" is not semver`)
    }
    const major = Number(match[1])
    const minor = Number(match[2])
    const patch = Number(match[3])
    if (target === 'major') {
      return `${major + 1}.0.0`
    }
    if (target === 'minor') {
      return `${major}.${minor + 1}.0`
    }
    return `${major}.${minor}.${patch + 1}`
  }
  if (!SEMVER.test(target)) {
    throw new Error(`Invalid version "${target}": pass patch, minor, major, or X.Y.Z`)
  }
  return target
}

function run(command: ReadonlyArray<string>): void {
  const { exitCode } = Bun.spawnSync([...command], {
    cwd: REPO_ROOT,
    stdio: ['inherit', 'inherit', 'inherit'],
  })
  if (exitCode !== 0) {
    throw new Error(`Command failed (${exitCode}): ${command.join(' ')}`)
  }
}

function capture(command: ReadonlyArray<string>): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync([...command], { cwd: REPO_ROOT })
  if (exitCode !== 0) {
    throw new Error(`Command failed (${exitCode}): ${command.join(' ')}\n${stderr.toString()}`)
  }
  return stdout.toString().trim()
}

async function replaceJsonVersion(file: string, nextVersion: string): Promise<void> {
  const source = await Bun.file(file).text()
  const updated = source.replace(/"version": "[^"]+"/, `"version": "${nextVersion}"`)
  if (updated === source) {
    throw new Error(`Could not update "version" in ${file}`)
  }
  await Bun.write(file, updated)
}

const args = Bun.argv.slice(2)
const dryRun = args.includes('--dry-run')
const target = args.find(arg => !arg.startsWith('-'))

if (target === undefined) {
  console.error('Usage: bun run release <patch|minor|major|X.Y.Z> [--dry-run]')
  process.exit(1)
}

const currentVersion = cliPackage.version
const nextVersion = resolveNextVersion(currentVersion, target)
const tag = `v${nextVersion}`
const isPrerelease = nextVersion.includes('-')

const branch = capture(['git', 'rev-parse', '--abbrev-ref', 'HEAD'])
if (branch !== 'master') {
  throw new Error(`Release must run from master (current branch: ${branch})`)
}

const existingTags = capture(['git', 'tag', '--list', tag])
if (existingTags === tag) {
  throw new Error(`Tag ${tag} already exists`)
}

if (dryRun) {
  console.info(`Dry run: ${currentVersion} -> ${nextVersion} (${tag})`)
  console.info(
    'Would update: apps/cli/package.json, apps/vitest-xcode/package.json, README.md, bun.lock',
  )
  console.info(
    'Would run: bun install, bun run format, bun run typecheck, bun run lint, bun run format:check, bun run test:integration',
  )
  console.info(`Would commit: "Release xct ${nextVersion}", tag ${tag}, push origin master ${tag}`)
  console.info(`Would create GitHub release ${tag}${isPrerelease ? ' (--prerelease)' : ''}`)
  console.info('Would run: bun run publish:npm')
  process.exit(0)
}

const dirty = capture(['git', 'status', '--porcelain'])
if (dirty.length > 0) {
  throw new Error('Working tree is not clean; commit or stash changes before releasing')
}

if (Bun.which('gh') === null) {
  throw new Error('gh CLI is required to create the GitHub release')
}

await replaceJsonVersion(CLI_PACKAGE, nextVersion)
await replaceJsonVersion(VITEST_PACKAGE, nextVersion)

const readmeSource = await Bun.file(README).text()
const readmeUpdated = readmeSource.replace(
  /mise use github:isnifer\/xct@[^\s]+/,
  `mise use github:isnifer/xct@${nextVersion}`,
)
if (readmeUpdated === readmeSource) {
  throw new Error('Could not update mise version in README.md')
}
await Bun.write(README, readmeUpdated)

run(['bun', 'install'])
run(['bun', 'run', 'format'])
run(['bun', 'run', 'typecheck'])
run(['bun', 'run', 'lint'])
run(['bun', 'run', 'format:check'])
run(['bun', 'run', 'test:integration'])

run([
  'git',
  'add',
  'apps/cli/package.json',
  'apps/vitest-xcode/package.json',
  'README.md',
  'bun.lock',
])
run(['git', 'commit', '-m', `Release xct ${nextVersion}`])
run(['git', 'tag', tag])
run(['git', 'push', 'origin', 'master', tag])
run([
  'gh',
  'release',
  'create',
  tag,
  '--title',
  tag,
  '--generate-notes',
  ...(isPrerelease ? ['--prerelease'] : []),
])
run(['bun', 'run', 'publish:npm'])

console.info(`Released ${nextVersion} (${tag})`)
