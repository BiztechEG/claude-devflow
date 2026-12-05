# devflow

Formerly `project-starter` (renamed in 0.5.0; see [Moving from project-starter](#moving-from-project-starter)).

A Claude Code plugin that starts any new project with the same way of working, taken from a real project and made generic:

- requirements with stable IDs, each with a board card and acceptance criteria;
- decisions as ADRs (one file each, superseded, never rewritten);
- a board generated from Markdown cards (dependencies, phases, gates, next card), offline, in English or Arabic;
- a testing policy (`docs/testing.md`), checks run before every pull request and merge (`tools/checks/run-checks.mjs`, optional coverage floor) and a pull request template;
- independent read-only review batches (Codex by default; opencode or review agents, each with a model of your choice) with a triage log; review can be required, optional or off per project;
- `NEXT.md` for session hand-off, `CHANGELOG.md` and tags for releases;
- optional modules for an outside client, regulated systems (GAMP 5 validation), data migration, design-first sign-off and offline installs;
- usage kept down: a small `CLAUDE.md` with a budget check, a SessionStart warning when a project's context files grow, `/devflow:slim` to shrink them without losing a line, `/devflow:machine-setup` for the machine settings, and the effort set per task (high for hard work, low for small edits);
- `/devflow:doctor` to find what is wrong and the command that fixes it, `/devflow:help` for the commands and where the project stands;
- stack presets: `dotnet` (.NET, Blazor or Web API), `laravel` (PHP, Laravel, MySQL), `nextjs` (Next.js, React, Tailwind) and `python` (FastAPI, PostgreSQL); more can be added.

## Needs

- Claude Code, Git, and Node.js 18 or later (the scripts have no packages).
- For the default reviewer, the Codex CLI signed in; without it, choose the `agents` reviewer (a read-only reviewer inside Claude) at kickoff.
- On Windows, Git Bash (it comes with Git) for the review script.
- Claude Code 2.1.257 or later for `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` (`/devflow:machine-setup` checks the version and leaves it out on older ones).

## Install (once per machine)

In Claude Code:

```
/plugin marketplace add BiztechEG/claude-devflow
/plugin install devflow@biztech
```

Or from a terminal: `claude plugin marketplace add BiztechEG/claude-devflow` and `claude plugin install devflow@biztech`. The repository is public; your Git must be able to reach GitHub. This GitHub marketplace is the recommended way: every machine gets the same version and updates come with one command.

The plugin has three options, the review defaults for **new** projects: `review_policy` (`required`, `optional` or `off`), `reviewer` (`codex`, `opencode` or `agents`) and `reviewer_model` (empty = the tool's default). Claude Code asks for them when the plugin is enabled, or set them later with `/config` or `/devflow:review-settings --global`. Kickoff still asks per project, with these as the recommended answers.

Then, once per machine: `/devflow:machine-setup` (subagents on Sonnet, an earlier auto-compact, unused plugins off except in the projects that need them; it shows every change and asks first).

**Updates:** turn on auto-update for the `biztech` marketplace (`/plugin` → Marketplaces → `biztech` → enable auto-update; third-party marketplaces start with it off), or by hand: `claude plugin marketplace update biztech`, then `claude plugin update devflow@biztech`, then restart Claude Code. A project keeps the copy of the board, checks and review tools it was made with: run `/devflow:update` in it to bring them up to the installed version.

Without access to GitHub (an offline or closed network), the alternative: clone the repository on a machine that has access (or download it as a ZIP), copy the folder over, and run `/plugin marketplace add <path to the folder>`, then `/plugin install devflow@biztech`. For an update, replace the folder and run the two update commands above. Claude Code itself still needs to reach the model; the kit's scripts (`scaffold.mjs`, the board, `run-checks.mjs`) run with Node alone, and the preset skeletons download packages (composer, npm, uv, NuGet).

### Moving from project-starter

1. `claude plugin uninstall project-starter@biztech`, then `claude plugin marketplace update biztech` and `claude plugin install devflow@biztech` (with the old repository URL, GitHub redirects to `BiztechEG/claude-devflow`; `git remote set-url origin https://github.com/BiztechEG/claude-devflow` in a clone).
2. `~/.claude/project-starter.json` is still read while `~/.claude/devflow.json` does not exist; rename it when convenient.
3. In a project made before the rename, replace `/project-starter:` with `/devflow:` and `project-starter:reviewer` with `devflow:reviewer` in `CLAUDE.md`, `NEXT.md` and `docs/` (one commit). Nothing else in the project names the kit.

Claude Code runs a **copy** of the plugin (`~/.claude/plugins/cache/biztech/devflow/<version>/`), so edits here do not reach it by themselves, and `claude plugin update` does nothing while `version` in `plugin.json` is unchanged. After editing the kit, either bump the version and run `claude plugin update devflow@biztech`, or reinstall (`claude plugin uninstall devflow@biztech`, then `install` again); then start a new session or `/reload-plugins`. To try edits without installing, start Claude Code with `claude --plugin-dir plugins/devflow` from this folder.

Optional defaults for new projects, in `~/.claude/devflow.json`:

```json
{ "defaultReplyLanguage": "ar-eg", "defaultPreset": "dotnet", "defaultReviewer": "codex", "defaultReviewerModel": "anthropic/claude-opus-5-5", "defaultModules": [], "defaultHost": "github", "defaultMerge": "squash", "defaultCoverage": 80 }
```

Every key is optional. The plugin options above come before `defaultReviewer` and `defaultReviewerModel`; `"sessionCheck": false` mutes the SessionStart check; `"codexHomes": ["~/.codex", "~/.codex-work"]` lists several Codex accounts for the review tools (each folder logged in once with `CODEX_HOME=<folder> codex login`; see [USAGE.md](USAGE.md) §5). Without the file: reply language `en`, preset `none`, reviewer `codex`, no modules, host not chosen (card ENV-02), squash merge, no coverage minimum.

`/devflow:set-language ar-eg --global` writes the language default for you.

## Use

Short how-to for daily use: [USAGE.md](USAGE.md).

Open Claude Code in an empty folder and run `/devflow:kickoff`. Then, day to day (always use the full `/devflow:` name: a bare `/review` may run Claude Code's own review instead):

| Command | Does |
|---|---|
| `/devflow:kickoff` | Creates the project from the template and fills it from the conversation |
| `/devflow:request` | Records a requirement with an ID and its card |
| `/devflow:card` | Adds a work card, or starts or finishes a card |
| `/devflow:decision` | Records a decision as an ADR |
| `/devflow:question` | Adds a client question, or records its answer (client module) |
| `/devflow:pr` | Runs the checks, opens the pull request (or readies the branch when local only), merges after approval |
| `/devflow:review` | Sends work to the reviewer, then triages the findings (`--tool`, `--model` for one run) |
| `/devflow:review-settings` | Shows or changes the project's review: `on`, `off`, `optional`, `required`, `tool <name>`, `model <name>`; `--global` for new projects |
| `/devflow:summary` | End-of-task summary in the reply language |
| `/devflow:handoff` | Rewrites `NEXT.md` at the end of a session |
| `/devflow:release` | Changelog section, version and tag |
| `/devflow:update` | Brings the project's kit tools (board, checks runner, review scripts) and the session-hygiene block of `docs/process.md` up to the installed version; reports the context budget; never touches cards, `CLAUDE.md` or the config |
| `/devflow:slim` | Shrinks an oversized `CLAUDE.md`, `NEXT.md` or `MEMORY.md` index: moves text verbatim, with a backup and a no-line-lost check (any project) |
| `/devflow:machine-setup` | Machine settings that keep usage down (env, plugins per project); shows current → wanted and asks first |
| `/devflow:set-language` | Switches the reply language (`ar-eg` or `en`) |
| `/devflow:doctor` | Checks the machine and the project (settings, kit version, context budget, missed hand-off, board, reviewer, Git) and names the command that fixes each problem; changes nothing |
| `/devflow:help` | The commands in the project's language, the usual order, and where the project stands |
| `devflow:deep`, `devflow:quick` | Not typed: Claude invokes them by itself to set the effort for one turn, `xhigh` before a hard task, `low` before a small one |

Without Claude, the scaffold also runs by hand:

```
node plugins/devflow/scripts/scaffold.mjs --target <dir> --name "Name" [--code-name Name] --lang ar-eg --preset dotnet --modules client [--review-policy required|optional|off] [--reviewer codex] [--model <name>|default] [--host github|none] [--merge squash] [--coverage 80|none]
```

`scaffold.mjs --show-defaults` prints the review defaults this machine would use.

## Reviewers

- **codex** (default): `codex exec -s read-only`, a real read-only sandbox.
- **opencode**: runs its `plan` agent, which is read-only only as far as your opencode permissions allow. Deny edits and shell commands for that agent in your opencode config before using it. The script warns when the working tree changed during a run.
- **agents**: the plugin's `devflow:reviewer` agent inside Claude, with read-only tools (Read, Grep, Glob); no Codex or opencode needed. It runs on Sonnet unless `reviewer.model` names another; with `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` every subagent runs on `CLAUDE_CODE_SUBAGENT_MODEL` instead.

`reviewer.model` goes to `codex -m` or `opencode -m`. `reviewer.policy`: `required` (`/devflow:pr merge` waits for a finished triage), `optional` (offered; a skip is logged on the card) or `off`. `/devflow:review-settings` changes them and the CLAUDE.md rule together.

## Keeping usage down

Every request carries `CLAUDE.md` (with its imports) and the conversation so far, so the kit keeps both small:

- `CLAUDE.md` holds rules, not state: under 200 lines / 15 KB, no `@imports`; state is in `NEXT.md` (under ~150 lines), finished items in `docs/history/`. `node tools/checks/run-checks.mjs --context` measures them and runs first in every check.
- The plugin's SessionStart hook prints one line when `CLAUDE.md` or this project's `MEMORY.md` is over budget, or the machine settings are missing; otherwise it says nothing, and it never changes a file.
- `/devflow:slim` shrinks them; `/devflow:machine-setup` applies the machine settings; `docs/process.md` §8 has the session habits (one card per session, `/clear` after hand-off, Sonnet for routine work).
- **Effort per task.** `/devflow:machine-setup --effort medium` makes medium the everyday default. Claude then raises it to `xhigh` for one turn before a hard task (`devflow:deep`: design, a hidden bug, security, migrations, a large refactor) and lowers it to `low` before a small one (`devflow:quick`); `/devflow:review`, `/devflow:kickoff` and `/devflow:slim` run at `high`, `/devflow:summary`, `/devflow:doctor` and `/devflow:help` at `low`. A new project's `CLAUDE.md` has a one-line rule that makes Claude reach for both skills; `/devflow:update` offers it to older projects. `CLAUDE_CODE_EFFORT_LEVEL` beats all of these: `/devflow:doctor` warns when it is set.
- **One card, one conversation.** When a card is finished or merged, Claude ends with "`/devflow:handoff`, then `/clear`", and the SessionStart line points it out when cards changed after `NEXT.md` was last written (a hint: a checkout can look the same). Claude cannot clear the conversation or open a new one: you type `/clear`.

## Optional: autopilot

The main way stays one card per interactive session. When you are away from the keyboard, `/devflow:autopilot` can work through cards you approve, one at a time:

- A runner on your machine starts a fresh background session (`claude --bg --remote-control`) for each step: the **card** session (branch, work, tests, checks, commit on the branch), then the **review** session (pull request, review, triage, fixes, merge).
- Questions, permission prompts and the merge question reach the Claude app on your phone. Each push or pull request on the host waits for your yes there, and each merge waits for an explicit "Merge".
- A declined merge, a failed step or a decision only you can take stops the run; a usage limit is waited out and the same session resumed. A hand-off session closes the run.
- `plan` shows the cards it would take (todo, each dependency merged or earlier in the run, sizes S and M, at most 3 by default); `start` asks for one yes; `status` and `stop` follow it. Settings: `.project/config.json` → `autopilot`. Needs Claude Code 2.1.337 or later signed in with a claude.ai account, and the project folder trusted.


Project files, code and commits are always in English. `replyLanguage` in the project's `.project/config.json` sets the language of Claude's messages, the review reports and the board page: `ar-eg` (Egyptian Arabic with English technical terms) or `en` (all English). It is not asked at kickoff: the default comes from `~/.claude/devflow.json` and can be switched any time with `/devflow:set-language`.

## Layout

```
.claude-plugin/marketplace.json          the marketplace ("biztech")
plugins/devflow/
├─ .claude-plugin/plugin.json
├─ skills/<name>/SKILL.md                the commands above
├─ agents/reviewer.md                    read-only reviewer for the "agents" reviewer
├─ hooks/hooks.json                      SessionStart: scripts/session-check.mjs (one line, or silence)
├─ scripts/scaffold.mjs                  creates a project (never overwrites a file)
├─ scripts/set-language.mjs              switches the reply language
├─ scripts/update.mjs                    updates a project's kit tools (kit-tools.mjs: the list and hashes)
├─ scripts/review-settings.mjs           review policy, tool and model (review-policy.mjs: the CLAUDE.md rule)
├─ scripts/slim.mjs                      measure, back up and verify for /devflow:slim
├─ scripts/machine-setup.mjs             status and apply for /devflow:machine-setup (user-settings.mjs: merge with backup)
├─ scripts/doctor.mjs                    the checks of /devflow:doctor (reads only)
├─ scripts/help.mjs                      the command list and project state of /devflow:help
└─ template/
   ├─ core/                              files every project gets
   ├─ lang/en.md, lang/ar-eg.md          the Communication block of CLAUDE.md
   ├─ modules/<name>/module.json+files/  optional parts
   └─ presets/<name>/preset.json+files/  stack presets
```

Tests: `node tests/board.test.mjs` scaffolds projects in the temp folder and checks the board, the scaffold, the checks runner, the context budget, the SessionStart check, slim, machine setup, the review settings, doctor and help (exit 1 on a failure). Changes: [CHANGELOG.md](CHANGELOG.md).

File formats: [template/core/docs/conventions.md](plugins/devflow/template/core/docs/conventions.md).

## Extending

- **New module:** `template/modules/<name>/module.json` (`title`, `docs`, `constraints`, `codeConventions`, `testing`, `phases`, `gates`, `replacements`) and a `files/` folder copied into the project. Card templates may use `{{PHASE:<key>}}` and `{{DATE}}`.
- **New preset:** `template/presets/<name>/preset.json` (`title`, `stack`, `openChoices`, `skeleton`, `codeConventions`, `commands`, `testCommand`, `checks`, `coverage`, `testing`, `runSteps`, `gitignore`) and `files/`. `checks` are the build and test commands (the board check is added after them); `coverage` is `{ replaces, command, report, file }`: the test check that writes a Cobertura report, used instead of `replaces` when a coverage minimum is set; `testing` lines go into `docs/testing.md` §1. `openChoices` are the decisions the preset leaves open (front end, language): they become one ENV-01 criterion, decided as ADRs before the skeleton. `skeleton` tells ENV-01 how to make the project's skeleton (a generator that needs an empty folder runs in a temporary folder and its files are moved in). `{{CODE_NAME}}` anywhere in `preset.json` becomes the project's code name. Commands in `checks` run through the shell on Windows too: call scripts through their interpreter (`php vendor/bin/pint`, not `vendor/bin/pint`).
- Update `docs/conventions.md` §7 and the kickoff skill's module list when you add a module.
