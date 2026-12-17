---
type: task
status: IN_PROGRESS # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: apps/cli
---

# A TypeScript config, `xct.config.ts`, like `vitest.config.ts`

## Decision

2026-12-17: the config is `xct.config.ts`, whose default export is `defineConfig({ … })` imported from `@isnifer/xct` (npm refuses the unscoped name `xct` as too similar to existing packages), as `vitest.config.ts` does with `defineConfig` from `vitest/config`. The Effect Schema `XctConfig` is the one definition of the config; no JSON Schema is kept beside it.

## Acceptance criteria

- `@isnifer/xct` exports `defineConfig` from `packages/application/src/config/defineConfig.ts`, and a project that installs it gets the types of the Schema in its `xct.config.ts`.
- The fixtures under `Fixtures/` move to `xct.config.ts` when the TypeScript CLI replaces the Swift one.
