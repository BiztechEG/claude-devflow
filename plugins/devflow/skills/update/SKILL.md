---
name: update
description: Update a devflow project's kit tools (board, checks, review scripts) and the session-hygiene block to the installed kit version; reports the context budget.
disable-model-invocation: true
---

# Update the kit's tools in this project

Only `tools/board/`, `tools/checks/` and `tools/review/` are updated, plus `.project/kit.json` (the kit version and a hash of each tool file as the kit wrote it) and, in `docs/process.md`, the "Keeping usage down" block between `<!-- devflow:sessions -->` markers (added before §9 when missing). Cards, the rest of `docs/`, `CLAUDE.md` (except one line, after a yes: step 6), `README.md`, `.project/config.json`, the CI workflow and the hooks stay as they are. Messages in the reply language (`.project/config.json` → `replyLanguage`).

1. **Where:** the project root (it has `.project/config.json`). If `git status --short tools/ .project/kit.json` shows uncommitted changes, say so before going on: the update would mix with them.
2. **Dry run:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/update.mjs" --target .` It prints the project's recorded version → the kit's, and one line per file:
   - `add`, `update`: written by `--apply` (missing, or unchanged since the kit wrote it).
   - `current`: nothing to do.
   - `changed`: edited in this project since the kit wrote it.
   - `unknown`: no record (the project was made before the kit recorded hashes, 0.5.2).
   - the `docs/process.md` line: `add`, `refresh` or `current` (the session-hygiene block).
   Then it reports the **context budget** (CLAUDE.md with imports, NEXT.md, this project's MEMORY.md) and the **review policy**.
   "Everything is current" → say so, pass on the reports, make the effort-rule offer of step 6 if the dry run printed `Effort rule:`, and stop.
3. **Files that need a decision** (`changed`, `unknown`): for each, compare the project's file with the kit's (`git diff --no-index --stat <project file> "${CLAUDE_PLUGIN_ROOT}/template/core/<same path>"`, then the lines that matter) and say in one line whether the project's copy has its own edits or is only older. Then one AskUserQuestion (reply language, recommended option first): usually "replace the files that are only older, keep the ones with own edits". A kept file keeps its own edits; tell the supervisor what the kit changed in it, so they can merge it by hand later.
4. **Apply:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/update.mjs" --target . --apply` plus `--include <path,...>` for the `changed` / `unknown` files the supervisor chose to replace (or `--all` when they chose all); `--skip-process` if the supervisor does not want the process.md block.
5. **Check:** `node tools/board/build-board.mjs` (rebuilds the board with the new generator). When `tools/checks/` changed, also `node tools/checks/run-checks.mjs`; a failure is reported, never hidden.
6. **Report** (`/devflow:summary` format): the version from → to, the files written and kept, how to look at the result (open `docs/board/board.html`). From the reports: a WARN or FAIL in the context budget → suggest `/devflow:slim` (never slim `CLAUDE.md` here); `reviewer.policy not set` → it counts as `required`; `/devflow:review-settings` sets it and marks the CLAUDE.md rule. `Effort rule: CLAUDE.md does not name devflow:deep` → offer to add the `- **Effort follows the task:** …` line from `${CLAUDE_PLUGIN_ROOT}/template/core/CLAUDE.md` to the hard rules of `CLAUDE.md`, word for word, after a yes (the only `CLAUDE.md` edit this skill makes). Once per machine: `/devflow:machine-setup`. Commit only when the supervisor asks: `chore: update devflow tools to <version>` (no card; the tools and `.project/kit.json` only).
