---
name: slim
description: Shrink an oversized CLAUDE.md, NEXT.md or MEMORY.md index by moving text verbatim to docs and memory files, with a backup and a no-line-lost check.
disable-model-invocation: true
argument-hint: "[project folder]"
effort: high
---

# Slim the context files

CLAUDE.md (with CLAUDE.local.md and every `@import`) is sent with **every request**; MEMORY.md (first 200 lines / 25 KB) and NEXT.md at every session start. This moves text out of them **verbatim**: nothing is rewritten, summarised or dropped. Works on any project, made with devflow or not. Messages in the reply language (`.project/config.json` → `replyLanguage`, else the language the user writes in). Target: the argument, else the current folder.

Script: `node "${CLAUDE_PLUGIN_ROOT}/scripts/slim.mjs" <measure|backup|verify> --target "<dir>"`.

1. **Measure:** `slim.mjs measure`. It prints each file against its budget (CLAUDE.md files together: 200 lines / 15 KB, hard limit 300 / 30 KB; NEXT.md 150 lines; MEMORY.md 100 lines / 10 KB), CLAUDE.md by section (largest first) and the long MEMORY.md index lines. Everything within budget → say so and stop.
2. **Plan** (read the files; write nothing yet). For each large section, where it goes, preferring files that already exist:
   - running state, "current state", progress logs, dated entries → the newest lines to `NEXT.md` (where we are, next step; under ~150 lines), the rest to `docs/history/<YYYY-MM>.md` (append, oldest first, under a `## Moved from CLAUDE.md on <date>` heading);
   - command lists, build/run/deploy steps → `docs/runbook.md` or `docs/testing.md` if they exist, else `docs/commands.md`;
   - architecture, module or API detail → `docs/architecture/` or the existing doc on that topic;
   - MEMORY.md: each index line over ~150 characters → the whole line, unchanged, moves into the memory file it points to (append it under `## From the index`), and a new index line takes its place: `- [Title](file.md) — short hook` (one line, under ~150 characters). An entry without a file gets one.
   CLAUDE.md keeps: what the project is (a few lines), hard rules, communication, stack, code conventions, the 3-5 everyday commands, and a **"Where things are"** table (file → when to read it) pointing at every file that received text. Never add `@imports` (they load into context the same way). Show the plan as a table (section, lines, KB, destination) with the size before and the estimated size after, then one AskUserQuestion (reply language, recommended option first): apply the plan / change it / stop. Nothing is written without a yes.
3. **Back up:** `slim.mjs backup` (add `--into <path>` for each destination outside the root, `docs/`, `.claude/` and the memory folder). It copies every file text may move from or to (CLAUDE.md, CLAUDE.local.md, imports, NEXT.md, the Markdown files of the root, `docs/` and `.claude/`, the whole memory folder, and `--into`) to a new folder under `~/.claude/devflow-backups/<project>/` (outside the repository). Say where.
4. **Move:** cut each block and paste it unchanged at its destination (copy the lines exactly, including tables and code fences; a heading may be added above a moved block). Only then shorten the source. Moving a line from CLAUDE.md to NEXT.md is fine; deleting a line is not, even a duplicate: put duplicates in `docs/history/` too.
5. **Verify:** `slim.mjs verify --backup "<backup dir>"` (the `--into` paths given to backup are checked again by themselves). It counts every non-empty line (indentation kept, trailing spaces ignored) across all the backed-up files and fails if the project now holds a line fewer times than before, a deleted duplicate included: put those lines back and run it again until it passes. A devflow project: also `node tools/board/build-board.mjs` (links) and, if present, `node tools/checks/run-checks.mjs --context`.
6. **Report** (reply language): before → after per file from the verify output (lines, KB, ~tokens; note that the real token count is about 40% higher than bytes / 4), where each block went, the backup folder, and that nothing was committed. Commit only when the supervisor asks (`docs: slim CLAUDE.md and NEXT.md`). Remind them to start a new session so the smaller files are what loads.
