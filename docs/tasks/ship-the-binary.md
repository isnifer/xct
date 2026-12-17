---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli
---

# Ship the xct binary to the people who use it

## Decision

2026-12-17: xct reaches its users as one binary built with `bun build --compile` (`bun run build` writes `apps/cli/dist/xct`), never as TypeScript sources run with `bun`. The binary serves `@isnifer/xct` to `xct.config.ts` itself, so a project needs no `node_modules` to run it.

## Acceptance criteria

- A release publishes the binary for macOS on arm64 and x86_64, the way the Swift xct's releases are published.
- `@isnifer/xct` on npm carries only `defineConfig` and its types, for a project that wants them in its editor.
