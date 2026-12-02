# CLAUDE.md: {{PROJECT_NAME}}

{{PROJECT_SUMMARY}}

## Current phase and hard rules

- The current phase, what is allowed in it and what comes next are in `NEXT.md` (session start) and `docs/plan.md` (phases and gates).
- **Commit only when the supervisor asks.** Commit messages are in English and start with the card ID (`ORD-01: …`; several cards: all their IDs; board or `NEXT.md` upkeep alone: `docs:`; kit tools update (`/devflow:update`): `chore:`).
- **No work outside the board.** A new request is recorded in `docs/requirements.md` with an ID first, then gets its card (`/devflow:request`). Work found while doing a card becomes its own card (`/devflow:card`), not a hidden extra.
- **Decisions are recorded the moment they are made** as an ADR in `docs/adr/` (`/devflow:decision`). Never rewrite an accepted ADR: supersede it with a new one.
{{REVIEW_RULE}}
- **Effort follows the task:** invoke `devflow:deep` first for a hard task (design, a hidden bug, security, migration, a large refactor) and `devflow:quick` first for a small one (a wording edit, a rename, a short question).
- **This file stays small** (under 200 lines / 15 KB): it is sent with every request. Never write state, progress or history here: state goes to `NEXT.md`, finished items to `docs/history/`, long command lists to `docs/testing.md` or a runbook, detail to the files under "Where things are". No `@imports` (they load the same way). `node tools/checks/run-checks.mjs --context` measures it; `/devflow:slim` shrinks it.

## Roles

- The **supervisor** (the user) directs, decides, reviews and approves; talks to the client.
- **Claude** implements everything: analysis, design, code, tests, docs and board updates. With every card: what changed, where, and how to test it.
{{CLIENT_ROLE}}

## Communication

{{COMMUNICATION}}

## Workflow

The full process is in `docs/process.md`. In short:

1. **Start of session:** read `NEXT.md`, then run `node tools/board/build-board.mjs` for the next card.
2. **Start a card:** set `status: in-progress`, add `[start]` to its log, create the branch `<card-id>-slug`.
3. **While working:** log `[issue]` or `[note]` when it happens; record decisions as ADRs at once.
4. **Finish a card:** tests as `docs/testing.md` says, `node tools/checks/run-checks.mjs` passes, docs updated, `[done]` log line (what was done, files, how to test), `status: review`, both in the card's commit, end-of-task summary (`/devflow:summary`).
5. **Pull request and review:** `/devflow:pr open <ID>`, then `/devflow:review` on its diff as the review rule above says; triage; fix; `/devflow:pr merge <ID>` after the supervisor approves.
6. **End of session:** `/devflow:handoff` rewrites `NEXT.md`; then `/clear` or a new session (one card, one session).
7. **Release:** `/devflow:release` adds the `CHANGELOG.md` section and the tag.

## Where things are

Read a file when the task needs it, not up front.

| File | What it holds (read it when…) |
|---|---|
| `NEXT.md` | Where we stopped and what comes next (every session start). Under ~150 lines; rewritten by `/devflow:handoff` |
| `docs/history/` | Finished items moved out of `NEXT.md`, one file per month (looking for how something was done) |
| `docs/process.md` | How work flows, statuses, definition of ready and done, pull requests, sessions (unsure of a step) |
| `docs/testing.md` | What is tested, with which tools, and the checks before a pull request and a merge (writing tests) |
| `docs/requirements.md` | All requirements with stable IDs (`ORD-01`) (working on a requirement) |
| `docs/plan.md` | Phases, deliverables, gates (changing phase) |
| `docs/adr/` | One file per decision (`ADR-001`) (before changing a recorded choice) |
| `docs/architecture/` | Architecture notes (designing or touching structure) |
| `docs/board/cards/` | The board (`node tools/board/build-board.mjs`) |
| `docs/reviews/` | Review batches and their triage |
{{MODULE_DOCS}}

Format of every file: `docs/conventions.md`.

## Stack

{{STACK}}

## Non-negotiable constraints

{{CONSTRAINTS}}

## Code conventions

- Keep it simple: no extra layers, patterns or packages without a reason recorded in an ADR.
- Comment only non-obvious logic.
- Tests as `docs/testing.md` says: every rule of a requirement, with the requirement ID in the test name or attribute; every bug gets a failing test first.
- Never commit secrets or client data. Client files and backups live outside the repo or in ignored folders.
{{CODE_CONVENTIONS}}

## Commands

- Board: `node tools/board/build-board.mjs` (prints the next card; `--check` validates only)
- Checks before a pull request and a merge: `node tools/checks/run-checks.mjs` (`--list` shows them; they live in `.project/config.json` → `delivery.checks`)
{{REVIEW_COMMAND}}
{{COMMANDS}}
