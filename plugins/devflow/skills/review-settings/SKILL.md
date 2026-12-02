---
name: review-settings
description: Show or change a devflow project's review settings - on, off, optional or required, the reviewer tool and its model - or the defaults for new projects (--global).
argument-hint: "[show | on | off | optional | required | tool codex|opencode|agents|none | model <name>|default] [--global]"
---

# Review settings

Arguments: `$ARGUMENTS` (none = `show`). Messages in the reply language (`.project/config.json` → `replyLanguage`).

Script: `node "${CLAUDE_PLUGIN_ROOT}/scripts/review-settings.mjs" <command> [--dry-run] [--global]`. In a project it edits `.project/config.json` → `reviewer` (`tool`, `model`, `policy`) and the CLAUDE.md rule between `<!-- review -->` and `<!-- /review -->` (an older CLAUDE.md: it replaces the `- **Independent review` line and adds the markers; if neither is found it prints the block to add by hand).

| Command | Effect |
|---|---|
| `show` | tool, model, policy (missing policy = `required`), state of the CLAUDE.md rule |
| `on` / `required` | the merge waits for the review and a finished triage |
| `optional` | review is offered for each card; skipping writes `[note] review skipped` in the card log |
| `off` / `tool none` | no review |
| `tool codex\|opencode\|agents` | the reviewer (opencode spends API money: say so) |
| `model <name>` / `model default` | the model passed to it (`codex -m`, `opencode -m provider/model`, the agent's `model`); `default` = the tool's own |

1. **Show** first (`show`), then, when the arguments ask for a change, run it with `--dry-run` and show the before → after line. Changing the policy is a supervisor decision: if the supervisor did not ask for this exact change in this conversation, confirm with one AskUserQuestion (recommended option first).
2. **Apply:** the same command without `--dry-run`. Then follow its `Next:` line:
   - a policy change → an ADR with `/devflow:decision` (the old and new policy, why), linked to the card in progress or PM-01;
   - a tool or model change → `- <today> [note] reviewer <tool>, model <model>` on the card in progress (or PM-01).
3. **Agents and the model:** with `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` on this machine (see `/devflow:machine-setup`), every subagent, the reviewer included, runs on `CLAUDE_CODE_SUBAGENT_MODEL` whatever model is set here: say so when `tool` is `agents` and the model differs.
4. **`--global`:** the defaults for **new** projects (`~/.claude/settings.json` → `pluginConfigs["devflow@biztech"].options`: `review_policy`, `reviewer`, `reviewer_model`). Show the change and ask (AskUserQuestion) before writing; the script backs the file up and merges. Existing projects keep their own settings. The same options can be changed in Claude Code with `/config` (plugin options).
5. **One run only** (not a setting): `/devflow:review <scope> --tool X --model Y`.

Report in one or two lines: what changed, where, and the ADR or note written. Commit only when the supervisor asks (with the ADR: `docs: review policy <policy> (ADR-NNN)`).
