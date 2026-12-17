---
type: task
status: TODO # TODO | IN_PROGRESS | DONE
created: 2026-12-18
area: skills, apps/cli
---

# Update the xct skill and install it into agents with one command

## Problem

`skills/xct/SKILL.md` describes the Swift xct: `xct.config.json`, its flags, reporters and exit codes. It does not teach
`xct.config.ts` with `defineConfig`, nor what 0.17 runs and refuses. An agent gets the skill only by copying the folder
by hand into its own skill directory.

## Approach

Like `rex skill`: the skill's text ships inside the xct binary, and subcommands install it into the agents found on the
Mac (Claude Code, Codex and the others), each into the directory its config variable names (`CLAUDE_CONFIG_DIR`,
`CODEX_HOME`) or its default one, and into the shared `~/.agents/skills` when no agent is found. Running it again
updates what an older xct installed; a skill named `xct` that xct did not install is left alone unless forced.

## Acceptance criteria

- `SKILL.md` matches the TypeScript xct: the configuration in `xct.config.ts`, the flags, subcommands and exit codes it
  has.
- `xct skill setup` installs the skill into every agent found, `--agent` names some; `xct skill status` reports each
  agent's skill as missing, current or outdated; `xct skill remove` removes what xct installed; `xct skill show` prints
  the skill.
- Setup and remove are idempotent, and tested against a temporary home directory.
- The README and `docs/running.md` name `xct skill setup`.
