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

- A project that installs `@isnifer/xct` from npm gets the types of the Schema in its `xct.config.ts`: the package is published with its TypeScript sources, or built to JavaScript with declarations.
- The fixtures under `Fixtures/` keep only `xct.config.ts` when the TypeScript CLI replaces the Swift one; until then `Fixtures/Sample` has both.
