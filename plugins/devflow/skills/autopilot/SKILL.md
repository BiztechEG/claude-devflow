---
name: autopilot
description: Optional - work through approved board cards unattended, each step in a fresh background session the supervisor answers from the Claude app (Remote Control). Start, status or stop a run.
argument-hint: "[plan | start [--cards A,B] [--max N] [--model m] | status | stop]"
disable-model-invocation: true
---

# Autopilot (optional)

Arguments: `$ARGUMENTS` (none = `plan`). Messages in the reply language (`.project/config.json` → `replyLanguage`).

The normal way stays one card per interactive session. The autopilot is for when the supervisor is away from the keyboard: a runner on this machine starts a fresh background session (`claude --bg --remote-control`) per step. Questions, permission prompts (push, pull request) and the merge question reach the supervisor's phone. Per card there are two sessions: the **card** session (branch, work, tests, checks, commit on the branch), then the **review** session (`/devflow:pr open`, `/devflow:review`, triage, fixes, merge after an explicit "Merge" from the phone). A hand-off session closes the run.

Script: `node "${CLAUDE_PLUGIN_ROOT}/scripts/autopilot.mjs" <command>`. State, log and report live in `.project/autopilot/` (ignored by Git).

## plan / start

1. **Preflight:** `autopilot.mjs plan` (add `--cards A,B` or `--max N` from the arguments). It checks Claude Code's version, a clean tree on `main`, a board with no warnings and no card in progress, no other run going and no session the last run left open, and lists the cards a run takes in board order: `todo`, each dependency merged or earlier in the same run, size in `autopilot.sizes`, at most `autopilot.maxCards`. Show the list and anything skipped. If it says "Cannot start", give the reasons and how to fix each; stop.
2. **More checks** (the script does not run them):
   - `node tools/checks/run-checks.mjs` passes on `main`; if not, stop: a run starts from green.
   - Review policy `required` with reviewer `codex`: `node tools/review/usage.mjs` shows room for at least one batch on some account; if not, say when it resets and stop.
   - Remote Control needs Claude Code signed in with a claude.ai account; the Claude app on the phone shows the sessions, and push notifications must be on to hear about questions.
3. **One yes:** one AskUserQuestion with the cards in order and what the run will do: commits on each card's branch; each push or pull request on the host only after a yes from the phone (`autopilot.push: "never"`: none); each merge only after "Merge" from the phone; a declined or unanswered merge, a failed step or a supervisor decision stops the run. at the end, a hand-off session updates `NEXT.md` and the card logs and commits them on `main` in one commit (`docs: hand-off after the autopilot run`). Options: "Start" (recommended), "Not now". That yes is the permission for the commits on those branches and for that one hand-off commit on `main`, nothing more.
4. **Start:** `autopilot.mjs start --cards <the approved list, comma separated>` (and `--model` if asked). The runner works in the background; this session can close. Tell the supervisor:
   - the sessions appear in the Claude app as "<project> <ID> card" / "<project> <ID> review";
   - `/devflow:autopilot status` shows where it is, `/devflow:autopilot stop` ends it after the current step;
   - do not work in this folder while the run goes (it switches branches).
   - If the first session fails with "not trusted": run `claude` in the project folder once, accept the trust prompt, and start again.

## status

`autopilot.mjs status`: the run, the current step and its session, the cards done, why it ended. Add the last lines of `.project/autopilot/report.md`. A step "waiting" means a session is open with a question for the supervisor: answer it in the Claude app (or `claude attach <id>` here). A run that ended with sessions left open names them; a new run will not start until they are answered or closed (`claude stop <id>`, `claude rm <id>`).

## stop

`autopilot.mjs stop`: the run finishes the current step (a running review is never cut), then hands off and ends. To end the current step at once: `autopilot.mjs stop` first, then `claude stop <id>` (the id from `status`); the run closes that session and ends without a hand-off, so check the branch and the tree before the next run. A `claude stop <id>` alone is taken as an idle session still waiting on the supervisor.

## Settings

`.project/config.json` → `autopilot` (all optional): `maxCards` (3), `sizes` (`["S","M"]`), `model` (null = the default), `push` (`"ask"` or `"never"`), `waitHours` (12: how long a step may wait on the supervisor before the run ends, leaving the session open). Format: `docs/conventions.md` §2.

Commit only what the run's sessions commit; this skill itself commits nothing.
