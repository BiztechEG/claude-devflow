# Changelog

Changes to the devflow plugin. Versions follow [Semantic Versioning](https://semver.org/); the version is `plugins/devflow/.claude-plugin/plugin.json` → `version`. Existing projects pick up tool changes with `/devflow:update`.

## [0.9.0] - 2026-12-05

### Added
- `/devflow:autopilot` (optional, typed by the supervisor only): works through approved cards with a fresh background session per step (`claude --bg --remote-control`), the card session then the review session, and a hand-off at the end. Questions, push and pull request permissions and the merge question reach the Claude app; a declined merge, a failed step or a supervisor decision stops the run; a usage limit is waited out and the same session resumed; one run per project (a lock), and no new run while a session from the last one is still open. `plan`, `start`, `status`, `stop`; settings in `.project/config.json` → `autopilot`; state in `.project/autopilot/` (ignored).
- Board: `build-board.mjs --json` prints the next card, the queue and every card as JSON (writes nothing); `--merged-only` counts only `done` cards as delivered.

Existing projects get the board's `--json` with `/devflow:update`; the autopilot itself lives in the plugin.

## [0.8.1] - 2026-12-05

Fixes from the review of 0.8.0 (several Codex accounts).

### Fixed
- `usage.mjs`: an account with figures for only one of the two windows has unknown room. It is picked after the accounts with full figures, and never when the window it has is at or under the limit (before, the missing window was ignored and the account could win over one with full figures).
- `usage.mjs`: an account whose session files cannot be read (for example `sessions` is a file) is reported as unreadable and never picked; the other accounts are still picked (before, it stopped the pick for every account). `--skip` accounts are no longer read at all.
- `usage.mjs` and `/devflow:doctor`: a path that is a file, not a folder, is not an account: never picked, and doctor warns "not found (or not a folder)".
- `run-review.sh`: the usage-limit retry looks only at the last lines of the codex log. The rest of the log is the reviewer's transcript, which may quote the same words from a file it read.
- `usage.mjs`: the `run-review.sh --at HH:MM` hint is rounded up to the next minute, so the wait never ends before the reset.
- `usage.mjs` and `/devflow:doctor`: a `CODEX_HOMES` or `"codexHomes"` with no folder in it (for example `";"` or `[]`) is reported and the next source is used, instead of zero accounts.

Existing projects get the fixed `usage.mjs` and `run-review.sh` with `/devflow:update`.

## [0.8.0] - 2026-12-05

Several Codex accounts for the review tools.

### Added
- **Several Codex accounts.** Each account is its own `CODEX_HOME` folder, logged in once with `CODEX_HOME=<folder> codex login`. List them in `~/.claude/devflow.json` as `"codexHomes": [...]`, or in the `CODEX_HOMES` variable (`;` on Windows, `:` elsewhere; `~` is expanded), which comes first. With neither, the one account is `CODEX_HOME`, else `~/.codex`.
  - `tools/review/usage.mjs` shows each account's 5-hour and weekly figures with its folder. `--pick <percent>` prints the folder with the most room above that percent, or exits 1 with the earliest reset; `--homes` lists the folders. A folder with no session files yet has unknown usage and is picked last. It reads only `<folder>/sessions`, never `auth.json`, tokens or emails.
  - `tools/review/run-review.sh` (codex) picks the account before each batch, runs codex with `CODEX_HOME` set to it, names the folder in the `batch N start` line, and on a usage-limit failure tries the next account once before it stops. `REVIEW_MIN_LEFT` (default 25) sets the room an account needs. With one account it runs as before.
  - `/devflow:doctor` shows an INFO row with the accounts and warns about a listed folder that does not exist or a `codexHomes` that is not a list.
  - The review skill and `docs/conventions.md` explain how to add an account, and the triage batch row names the account folder.

### Changed
- `usage.mjs` respects `CODEX_HOME` with one account (it always read `~/.codex` before). With `CODEX_HOMES`, `codexHomes` and `CODEX_HOME` unset, its output is the same as before.
- `run-review.sh` already passed `reviewer.model` as `codex -m`; a test now covers it.

Existing projects get the new `usage.mjs` and `run-review.sh` with `/devflow:update`.

## [0.7.0] - 2026-12-02

Help, a health check, effort that follows the task, and a reminder to start a new conversation per card.

### Added
- **`/devflow:doctor`** checks the machine and the project without changing anything, and names the command that fixes each problem. Each row is OK, WARN, FAIL or INFO. It covers:
  - the machine: Node, Claude Code, the usage settings, `CLAUDE_CODE_EFFORT_LEVEL`, the saved effort levels and the review defaults;
  - the project: kit tools behind the plugin, the context budget, a missed hand-off, board warnings, the reviewer on PATH and Git.

  `--json` prints a report; exit 1 on a FAIL. A settings or config file of the wrong shape is a FAIL row, not a crash, and `git status` runs without optional locks, so doctor never writes `.git/index`.
- **`/devflow:help`** lists the commands in the project's reply language, the usual order of work, and where the project stands (board counts, next card, `NEXT.md`, review). A script writes it, so it costs few tokens.
- **`devflow:deep` and `devflow:quick`**: skills that Claude invokes by itself to set the effort for the rest of the turn. `devflow:deep` sets `xhigh` before a hard task (design, a hidden bug, security, migrations, a large refactor). `devflow:quick` sets `low` before a small one (a text edit, a rename, a short question).
  - A new project's `CLAUDE.md` has an "Effort follows the task" rule naming both skills. In live trials, Claude invoked them only once the descriptions said "invoke first" and that rule was in place.
  - For existing projects, `/devflow:update` and `/devflow:doctor` point out a `CLAUDE.md` without the rule, and the update skill offers to add that one line after a yes.
  - On a one-command task Claude may skip `devflow:quick`, which costs nothing.
- **`/devflow:machine-setup --effort low|medium|high|xhigh`** saves the default effort: the top-level `effortLevel` and every per-model level already saved in `modelSettings`. `status` shows the saved levels and warns when `CLAUDE_CODE_EFFORT_LEVEL` overrides them.
- **Missed hand-off**: the SessionStart line and `/devflow:doctor` point it out when a card file (one the board reads) changed more than 10 minutes after `NEXT.md` was last written. It is a hint, not proof: a checkout that changes cards but not `NEXT.md` looks the same. Times in the future are ignored.

### Changed
- **Effort per command** (skill frontmatter):
  - `high`: `/devflow:review`, `/devflow:kickoff`, `/devflow:slim` and the `devflow:reviewer` agent;
  - `low`: `/devflow:summary`, `/devflow:set-language`, `/devflow:doctor` and `/devflow:help`;
  - no setting: the skills Claude may run in the middle of work (`card`, `request`, `question`, `decision`, `review-settings`), because a skill's effort lasts for the rest of the turn.
- **One card, one conversation**: after `card done`, after `pr merge` and in the summary, Claude ends with "`/devflow:handoff`, then `/clear`". Claude cannot clear the conversation or open a new one.
- The "Keeping usage down" block of `docs/process.md` mentions the effort skills and `/devflow:doctor`; `/devflow:update` refreshes it in existing projects.
- `update.mjs` and `doctor.mjs` share the tool-state code (`kit-tools.mjs`); `machine-setup.mjs` and `doctor.mjs` share the Claude Code calls (`claude-cli.mjs`).

## [0.6.1] - 2026-12-02

Fixes from the review of 0.6.0.

### Fixed
- **`/devflow:slim` verify** counts lines: the project must hold every old line at least as many times as before, so a deleted duplicate or a changed indentation fails. Trailing spaces still do not count.
- **`/devflow:slim` backup** also copies the files text may move into (the Markdown files of the root, `docs/` and `.claude/`, the whole memory folder, and `--into`), so an overwritten destination is caught and can be restored. Each backup gets its own folder, and no copy is ever overwritten.
- **Settings backups** (`/devflow:machine-setup`, `/devflow:review-settings --global`) carry a hash of the file's full path, so two projects' `settings.local.json`, or two backups in the same second, no longer overwrite each other.
- **The SessionStart hook** reports an auto-compact window below 100000 or not a whole number. It no longer asks for `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`, which older Claude Code versions do not know.
- **`/devflow:machine-setup apply --env wanted`** writes `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` only when `claude --version` is 2.1.257 or later, and says why when it leaves it out; `--force-model` writes it anyway.
- **Context budget** counts POSIX absolute imports (`@/path/file.md`). Memory folders are matched without case only on Windows and macOS.
- **`/devflow:update`** prints the budget rows when `~/.claude/projects` exists but holds no folder for the project.
- **`/devflow:review-settings --global`** shows the defaults as a new project would get them, `~/.claude/devflow.json` included, and lists ignored values. `model default --global` now also wins over `defaultReviewerModel` in `devflow.json`. A `defaultReviewer` that is not a known tool is ignored and reported (`scaffold.mjs --show-defaults`) instead of stopping the scaffold.

## [0.6.0] - 2026-12-02

Keeping Claude Code usage down, in every project and on every machine, and review settings you can change.

### Added
- **Context budget.** `node tools/checks/run-checks.mjs --context` measures `CLAUDE.md` (with `CLAUDE.local.md` and their `@imports`) and `NEXT.md`: warning at 200 lines / 15 KB, failure at 300 lines / 30 KB (`NEXT.md`: 150 lines). It runs first in every check run, and a failure stops the run. A project can change the limits in `.project/config.json` → `context` (`docs/conventions.md` §9).
- **SessionStart hook** (`hooks/hooks.json` → `scripts/session-check.mjs`). It prints one line when a project's context files or its auto memory index (`MEMORY.md`) are over budget, or when the machine lacks the usage settings. Otherwise it prints nothing. It never changes a file. Mute it with `"sessionCheck": false` in `~/.claude/devflow.json`.
- **`/devflow:slim`** shrinks an oversized `CLAUDE.md`, `NEXT.md` or `MEMORY.md` index in any project. It moves the text out word for word: state to `NEXT.md`, history to `docs/history/`, command lists to `docs/`. It takes a backup first and checks afterwards that no line was lost.
- **`/devflow:machine-setup`** sets the machine-wide settings, with a backup and asking first:
  - subagents on Sonnet (`CLAUDE_CODE_SUBAGENT_MODEL`, and `..._FORCE` on Claude Code 2.1.257 or later);
  - an earlier auto-compact (`CLAUDE_CODE_AUTO_COMPACT_WINDOW`);
  - plugins you rarely use turned off, and turned on again only in the projects that need them.
- **Review policy.** Each project has `reviewer.policy`:
  - `required`: `/devflow:pr merge` waits for a finished triage;
  - `optional`: the review is offered, and skipping it is noted on the card;
  - `off`: no review.
  The `CLAUDE.md` review rule sits between `<!-- review -->` markers and states the policy.
- **Reviewer model.** `reviewer.model` is passed to `codex -m` or `opencode -m`, or as the review agent's model.
- **`/devflow:review-settings`** shows or changes the review of the current project, and keeps the `CLAUDE.md` rule in step: `on`, `off`, `optional`, `required`, `tool <name>`, `model <name>|default`. Add `--global` to change the defaults for new projects. It also upgrades projects from before 0.6.0, which have the old one-line rule or reviewer `none`.
- **One-off reviewer or model** for a single review: `/devflow:review <card> --tool agents --model opus`, or `REVIEW_TOOL` / `REVIEW_MODEL` with `tools/review/run-review.sh`. `REVIEW_ONCE=1` runs one review when the policy is off.
- **Plugin options** (`userConfig`): `review_policy`, `reviewer`, `reviewer_model`. These are the review defaults for new projects. Claude Code asks for them when the plugin is enabled, and `/config` changes them later. A scaffold flag comes first, then these options, then `~/.claude/devflow.json`, then the built-in defaults. `scaffold.mjs --show-defaults` prints what this machine would use.
- **Kickoff** asks one more round of questions: the review policy, the reviewer and its model.
- **`docs/history/`** in new projects: finished `NEXT.md` items go there word for word, in one file per month.
- **`CHANGELOG.md`**: this file.

### Changed
- **The `CLAUDE.md` template** has a hard rule that the file stays small (no state, no `@imports`). "Source of truth" is now "Where things are", which also says when to read each file. Step 6 of the workflow says to run `/clear` or start a new session after the hand-off.
- **`docs/process.md`** has a "Keeping usage down" block in §8, between `<!-- devflow:sessions -->` markers. It also gives review rules that depend on the policy.
- **`/devflow:handoff`**:
  - moves finished items to `docs/history/`;
  - keeps `NEXT.md` under about 150 lines;
  - runs the budget check;
  - ends by suggesting `/clear`.
- **No skill writes state into `CLAUDE.md`.**
- **`/devflow:update`**:
  - adds or refreshes the "Keeping usage down" block of `docs/process.md` (skip it with `--skip-process`);
  - reports the context budget and the review policy;
  - still never rewrites `CLAUDE.md`.
- **Cheaper to load:**
  - Every skill description is under 200 characters.
  - kickoff, update, slim, machine-setup, set-language and release run only when you type them (`disable-model-invocation`).
  - The reviewer agent runs on Sonnet.
- **New projects** git-ignore `.claude/settings.local.json`.
- **README** recommends installing from the GitHub marketplace, with auto-update turned on.

## [0.5.2] - 2026-11-14
- `/devflow:update` brings an existing project's kit tools up to the installed version.

## [0.5.1] - 2026-11-14
- Board text direction on Arabic pages.

## [0.5.0] - 2026-11-14
- The plugin is renamed from `project-starter` to `devflow`.

## [0.4.1] - 2026-11-14
- Fixes to the presets.

## [0.4.0] - 2026-11-14
- The laravel, nextjs and python presets.
