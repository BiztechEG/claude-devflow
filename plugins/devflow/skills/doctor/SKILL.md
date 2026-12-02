---
name: doctor
description: Check this machine and the devflow project for problems (settings, kit version, CLAUDE.md size, missed hand-off, board, reviewer, Git) and name the command that fixes each. Changes nothing.
disable-model-invocation: true
effort: low
---

# Check the machine and the project

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.mjs" --target .` and relay the result in the reply language (`.project/config.json` → `replyLanguage`, else the language the user writes in). The script only reads; do not fix anything here.

- Each row is `OK`, `WARN`, `FAIL` or `INFO`; a problem row ends with `→ <fix>`, the command that fixes it.
- Report the `FAIL` rows first, then `WARN`, each with its fix in one line. Do not list the `OK` rows one by one: say "the rest is fine". Mention an `INFO` row only when it matters to the user (saved effort levels, uncommitted changes).
- Exit 1 means at least one `FAIL`. "not a devflow project" means only the machine was checked.
- Offer to run the fix commands that the user types themselves (`/devflow:update`, `/devflow:slim`, `/devflow:machine-setup`, `/devflow:review-settings`); never run them unasked.
