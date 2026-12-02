# Changelog

Changes to the devflow plugin. Versions follow [Semantic Versioning](https://semver.org/); the version is `plugins/devflow/.claude-plugin/plugin.json` → `version`. Existing projects pick up tool changes with `/devflow:update`.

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
