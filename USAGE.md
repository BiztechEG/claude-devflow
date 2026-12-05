# Using devflow

A short guide for day-to-day use. What the kit is and how it is built: [README.md](README.md).

## 1. Install (once per machine)

```
claude plugin marketplace add BiztechEG/claude-devflow
claude plugin install devflow@biztech
```

Claude Code asks for the plugin's three options (review policy, reviewer, model): the defaults for new projects. Then restart Claude Code and run `/devflow:machine-setup` once (it shows the settings it would change and asks first). Turn on auto-update for the `biztech` marketplace in `/plugin` → Marketplaces. What the machine needs (Git, Node 18+, Codex or the `agents` reviewer): [README.md](README.md#needs). Always type the full command name (`/devflow:review`, not `/review`).

Coming from `project-starter` (the old name), or without access to GitHub: [README.md](README.md#install-once-per-machine).

## 2. Start a project

1. Open Claude Code in an empty folder.
2. Run `/devflow:kickoff`, and tell it in the same message what the project is and any requirements you already know.
3. Answer its questions: name, preset (`dotnet`, `laravel`, `nextjs`, `python` or `none`) and modules; then the review (required, optional or off; the reviewer; its model); then how work is delivered: where pull requests live (or not decided yet), the merge style, and a coverage minimum if you want one.
4. Read what it reports, then read the project's `CLAUDE.md` and `docs/process.md`. Card PM-01 waits for your approval of them.
5. Choose where the repository lives (card ENV-02). With preset `none`, also choose the stack (card ARC-02).

| Module | Choose it when |
|---|---|
| `client` | An outside client answers questions and accepts the work |
| `regulated` | The system is audited (ISO, GxP): risk per requirement, validation evidence |
| `migration` | Data comes from an old system |
| `design-first` | The client signs off screens before the build |
| `offline-deploy` | It is installed on a network without internet |

No module gives the light setup.

## 3. Every day

| You want to | Say |
|---|---|
| Know where things stand | Start the session; Claude reads `NEXT.md` and gives the next card |
| Add a feature, change or bug | `/devflow:request <one sentence>` |
| Add internal work (setup, refactor, tooling) | `/devflow:card new <title>` |
| Work on a card | `/devflow:card start ENV-01`, and later `done ENV-01` |
| Open the pull request of a finished card | `/devflow:pr open ENV-01` (runs the checks first) |
| See what waits on each branch | `/devflow:pr status` |
| Merge an approved card | `/devflow:pr merge ENV-01` |
| Approve a finished card | Tell Claude it is approved; the card goes to `done` |
| Record a decision | `/devflow:decision <the decision or the question>` |
| Ask the client something | `/devflow:question ask <question> [cards]`, then `answer Q-01 <answer>` |
| Get finished work reviewed | `/devflow:review ENV-01`, then read the triage |
| Stop for the day, or finish a card | `/devflow:handoff`, then `/clear` or a new session |
| Turn review on or off, or change the reviewer or its model | `/devflow:review-settings off` (or `on`, `optional`, `tool agents`, `model sonnet`) |
| See whether the context files grew too big | `node tools/checks/run-checks.mjs --context`; shrink them with `/devflow:slim` |
| Hand a build to anyone | `/devflow:release 1.2.0` |
| Bring the board and the other kit tools up to the installed devflow | `/devflow:update` (shows what changes, asks about files edited in the project) |
| Switch the reply language | `/devflow:set-language en` (or `ar-eg`; add `--global` for new projects) |
| Find what is wrong with the machine or the project | `/devflow:doctor` (each problem with the command that fixes it; changes nothing) |
| See the commands and where the project stands | `/devflow:help` |

Claude never commits, merges, tags or pushes until you say so.

What must be tested and which checks must pass before a pull request and a merge: the project's `docs/testing.md`. Run the checks yourself with `node tools/checks/run-checks.mjs`. The policy (host, merge style, checks, coverage) is in `.project/config.json` → `delivery`; changing it is a decision (ADR).

## 4. The board

- Windows: double-click `tools/board/build-board.cmd` to build it and open it in the browser.
- Any system: `node tools/board/build-board.mjs`, then open `docs/board/board.html`. Add `--watch` to keep it up to date while you work.
- Claude rebuilds it after every edit. If it reports a warning (a missing card, an unknown status), the board files need a fix.

## 5. Reviews

- **codex** (default): Claude checks both Codex limits first and runs the batch only if there is room; otherwise it says when to retry.
  - **Several Codex accounts** (for example a personal and a work subscription): log each one in once in its own folder, `CODEX_HOME=~/.codex-work codex login`, and list the folders in `~/.claude/devflow.json` as `"codexHomes": ["~/.codex", "~/.codex-work"]` (or in the `CODEX_HOMES` variable, `;`-separated on Windows, `:` elsewhere). `node tools/review/usage.mjs` then shows each account, and `run-review.sh` sends each batch on the account with the most room and tries the next one once if it hits the limit. `/devflow:doctor` lists the accounts and warns about a missing folder. Projects from before 0.8.0 get this with `/devflow:update`.
- **agents**: a read-only reviewer agent inside Claude; no other tool needed.
- **opencode**: costs API money; Claude asks before each batch.

With policy `required` a card merges only after its triage; with `optional` Claude offers the review and a skip is noted on the card; with `off` there is none. One run with another reviewer or model: `/devflow:review ENV-01 --tool agents --model opus`.

The reviewer only reads. Its report is kept as written in `docs/reviews/batch-N.md`; Claude checks each finding and logs the verdict in `docs/reviews/triage.md`. Decisions it cannot take come to you.

## 6. Defaults for new projects

`~/.claude/devflow.json` (every key optional; `~/.claude/project-starter.json`, the old name, is read while it does not exist):

```json
{ "defaultReplyLanguage": "ar-eg", "defaultPreset": "dotnet", "defaultReviewer": "codex", "defaultModules": [], "defaultHost": "github", "defaultMerge": "squash", "defaultCoverage": 80 }
```

The review defaults chosen when the plugin was enabled come first; change them with `/config` or `/devflow:review-settings --global`.

## 7. Keeping usage down

- One card, one session: `/devflow:handoff`, then `/clear` or a new session. Claude reminds you when a card is finished or merged; it cannot clear the conversation itself.
- Effort: `/devflow:machine-setup` can set medium as the default; Claude raises it for one turn before a hard task (`devflow:deep`) and lowers it before a small one (`devflow:quick`) by itself.
- Routine work on Sonnet (`/model sonnet`); few sessions at once.
- If Claude Code prints a `devflow:` line at session start, a context file is over budget (`/devflow:slim`) or the machine settings are missing (`/devflow:machine-setup`), or the last session may have ended without `/devflow:handoff` (cards changed after `NEXT.md` was written; a checkout can look the same). Mute it with `"sessionCheck": false` in `~/.claude/devflow.json`.

## 8. Optional: autopilot

For when you are away from the keyboard. Nothing changes unless you start it.

1. On `main`, clean tree, checks passing: `/devflow:autopilot` lists the cards it would take and asks once.
2. It works in the background: per card a "card" session, then a "review" session, each visible in the Claude app on your phone. Answer its questions there; each push or host pull request, and each merge, waits for your yes.
3. `/devflow:autopilot status` shows where it is; `/devflow:autopilot stop` ends it after the current step. Do not work in the same folder while it runs.
4. At the end a hand-off session updates `NEXT.md` and commits it on `main` (the one yes at the start covers that commit); `.project/autopilot/report.md` lists every step.

## 9. After changing the kit

Claude Code runs a cached copy of the plugin. After editing this repo, bump `version` in `plugins/devflow/.claude-plugin/plugin.json`, run `claude plugin marketplace update biztech` and `claude plugin update devflow@biztech`, then restart Claude Code.
