---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-17
area: packages/config
---

# A TypeScript config, `xct.config.ts`, like `vitest.config.ts`

## Problem

The Swift xct reads `xct.config.json`, checked by `schema/xct.config.schema.json` in the editor and by hand-written checks in `Config.swift`. The TypeScript xct needs a config, and two copies of its rules (a JSON Schema and the checks) drift apart.

## Decision

2026-12-17: the config is `xct.config.ts`, whose default export is `defineConfig({ … })` imported from `@isnifer/xct` (npm refuses the unscoped name `xct` as too similar to existing packages), as `vitest.config.ts` does with `defineConfig` from `vitest/config`. An Effect Schema is the one definition of the config: `defineConfig` takes its encoded type, and xct decodes the loaded module with it, refusing every invalid value with the path and the reason.

## Acceptance criteria

- `defineConfig` gives the editor completion and type errors from the Schema's encoded type alone; no JSON Schema is kept beside it.
- xct loads `xct.config.ts` from the project root with bun, decodes its default export with the Schema, and a refused value names its path and reason.
- Every key of the Swift `Config.runKeys` has a field, or its absence is recorded here.
- The fixtures under `Fixtures/` move to `xct.config.ts` when the TypeScript CLI replaces the Swift one.
