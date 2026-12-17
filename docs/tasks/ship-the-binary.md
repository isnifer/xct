---
type: task
status: IN_PROGRESS # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli
---

# Ship the xct binary to the people who use it

## Decisions

- 2026-12-17: xct reaches its users as one binary built with `bun build --compile` (`bun run build` writes `apps/cli/dist/xct`; `bun run --cwd apps/cli build:release` writes the release archives for arm64 and x86_64), never as TypeScript sources run with `bun`. The binary serves `@isnifer/xct` to `xct.config.ts` itself, so a project needs no `node_modules` to run it.
- 2026-12-17: npm carries the same binary, so `npx @isnifer/xct` and `bunx @isnifer/xct` run it: `@isnifer/xct` is the `xct` launcher (`apps/cli/src/npm/launchXct.ts`) with `optionalDependencies` on `@isnifer/xct-darwin-arm64` and `@isnifer/xct-darwin-x64`, which hold only the binary for their CPU. `bun run --cwd apps/cli pack:npm` writes the three into `apps/cli/dist/npm`; the release workflow publishes them, a pre-release under the `next` tag. The launcher ignores SIGINT: Ctrl-C reaches xct from the terminal itself, and passing it on would make one press two.

## Acceptance criteria

- The repository's `NPM_TOKEN` secret holds an npm token that may publish under `@isnifer`, and a published release puts the three packages on npm.
- `@isnifer/xct` on npm also exports `defineConfig` with its types, for a project that wants them in its editor.
