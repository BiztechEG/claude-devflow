---
name: handoff
description: End-of-session hand-off in a devflow project - rewrite NEXT.md, update card logs, move finished items to docs/history. Use when the user stops or asks to save the state.
---

# Session hand-off

`NEXT.md` is the first thing the next session reads. It is **rewritten, not appended**, and stays under ~150 lines. History belongs in `docs/history/`, card logs, Git and `CHANGELOG.md`. **Never write state, progress or a session log into `CLAUDE.md`**: it is sent with every request.

1. **Cards:** every card touched this session has its status and a log line for what happened (`[progress]`, `[done]`, `[issue]`). No card left `in-progress` without saying where it stopped.
2. **Facts:** `git status --short`, `git log --oneline -5`, current branch, card branches not merged yet (`git branch --no-merged main`) and their pull requests; running background jobs (reviews, builds) and their output files; the next card from `node tools/board/build-board.mjs`.
3. **Move what is finished:** anything in `NEXT.md` that no longer describes where we are (finished items, old sessions, resolved gotchas, extra sections) moves **verbatim** to `docs/history/<YYYY-MM>.md` (this month; create it with `# History <YYYY-MM>` if missing), appended under `## <today>, from NEXT.md`. Copy, never summarise; then remove it from `NEXT.md`.
4. **Rewrite `NEXT.md`** with exactly these lines (and its header note):
   - **Last session:** date and one line of what was done (card IDs).
   - **Branch / uncommitted:** branch name and what is not committed yet, not counting `NEXT.md` itself (or "clean").
   - **Running:** background jobs still running, with where their output lands (or "nothing").
   - **Waiting on the supervisor:** cards in `review` or `decision`, pull requests ready to merge, questions to answer.
   - **Waiting on others:** client questions (`clarify`), reviewer limits and their reset time.
   - **Next step:** the one thing to do first next session, then the next card.
   - **Watch out:** at most three gotchas found this session that the next session must know (only if any).
5. **Budget check:** if `tools/checks/run-checks.mjs` exists, run `node tools/checks/run-checks.mjs --context`. On WARN or FAIL, say which file and suggest `/devflow:slim` (never slim on your own).
6. Do not commit unless the supervisor asks.
7. Tell the user in the reply language: the next step, anything waiting on them, and to `/clear` or start a new session for the next card (a fresh session reads only `CLAUDE.md` and `NEXT.md`, instead of this whole conversation).
