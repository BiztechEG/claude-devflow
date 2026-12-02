---
name: help
description: List the devflow commands with what each does, the usual order of work, and where this project stands, in the project's language.
disable-model-invocation: true
effort: low
---

# devflow help

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/help.mjs" --target .` and show its output as it is, in a code block (it is already in the project's reply language; `--lang ar-eg|en` overrides). Do not rewrite or extend it.

Then add one line: the suggested next step, from the "Where this project stands" lines (the next card, a missing `NEXT.md`, or `/devflow:kickoff` outside a project). If the user asked about one command, answer that question from the list instead of showing all of it.
