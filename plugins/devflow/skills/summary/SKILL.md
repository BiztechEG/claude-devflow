---
name: summary
description: End-of-task summary for the supervisor of a devflow project, in its reply language: what changed, where, how to test, what waits on them. Use after every task or card.
effort: low
---

# End-of-task summary

Language: `.project/config.json` → `replyLanguage` (`ar-eg`: Egyptian Arabic, plain, with English technical terms; `en`: plain English). Code, paths and commands stay as they are.

Write for someone who can read code but did not write it. Keep it short; no repeat of what was already said in this turn.

1. **What changed:** per card ID, one or two lines in plain words (the behaviour, not the diff).
2. **Where:** the main files as clickable links (`[file.cs](src/file.cs#L42)`), and new ADRs.
3. **How to test:** exact commands, or the screen and the steps to click, and what you should see.
4. **Checks done:** `node tools/checks/run-checks.mjs` and its result (each check, coverage; say plainly if something failed or was skipped), the pull request or branch, review batch and its triage.
5. **Waiting on you:** decisions, approvals (cards in `review`), whether to commit, pull requests ready to merge.
6. **Next:** the next card. When a card was finished or merged in this conversation, add: `/devflow:handoff`, then `/clear`, before starting it (a fresh conversation reads only `CLAUDE.md` and `NEXT.md`; Claude cannot clear it).

Never claim a check you did not run. If a step was skipped, say so. The summary goes to the supervisor, not into `CLAUDE.md` or `NEXT.md` (`/devflow:handoff` writes `NEXT.md`).
