---
name: machine-setup
description: Apply the Claude Code machine settings that cut usage - subagent model, auto-compact window, unused plugins off except where needed - after showing current vs wanted and getting a yes.
disable-model-invocation: true
argument-hint: "[--compact 150000]"
---

# Machine setup

User-level settings that keep usage down on every project of this machine. Messages in the reply language (the project's `.project/config.json` → `replyLanguage`, else the language the user writes in). Arguments: `$ARGUMENTS`.

Script: `node "${CLAUDE_PLUGIN_ROOT}/scripts/machine-setup.mjs" <status|apply> …` (it backs up every settings file it writes to `~/.claude/devflow-backups/settings/` and merges: no key is ever dropped).

1. **Look:** `machine-setup.mjs status --project . [--compact <n>]`. It shows the Claude Code version, the env current → wanted, the installed plugins (enabled or not, from `claude plugin list --json`) and the MCP servers. Wanted env:
   - `CLAUDE_CODE_SUBAGENT_MODEL=sonnet` and `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1`: subagents run on Sonnet, whatever their definition says (needs Claude Code 2.1.257+; older: say "update Claude Code first" and leave FORCE out).
   - `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000`: the conversation is compacted before requests grow huge. Offer `150000` (`--compact 150000`) when this project's CLAUDE.md is within budget (`node tools/checks/run-checks.mjs --context`, or `slim.mjs measure`).
2. **Plugins and MCP servers:** every enabled plugin adds its skill list to every request of every project. List them with what each is for (its description in `claude plugin list`), then one AskUserQuestion (multiSelect, reply language): which ones they use **everywhere**. For each of the others, ask (same call or a second one) whether a project needs it, and which folder. claude.ai plugins are named `<name>@synced`. Never turn off `devflow@biztech` itself. MCP servers: show the list and their scope; moving a user-scope server to one project is `claude mcp get <name>` (note its command and env), `claude mcp remove -s user <name>`, then `claude mcp add -s local …` from that project; do it only for the servers the user names, one at a time, after a yes.
3. **Show the change** before writing: a table of key → current → new for `~/.claude/settings.json`, and for each project `.claude/settings.local.json` → `enabledPlugins` → `true`. One AskUserQuestion: apply / change / stop. Nothing is written without a yes.
4. **Apply:** `machine-setup.mjs apply --env wanted [--compact <n>] --disable <a@m,b@m>`, then for each project `machine-setup.mjs apply --enable-in "<project>" --plugins <a@m>` (a project-local `true` overrides the user `false`). `--env wanted` leaves `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` out when `claude --version` is older than 2.1.257 or unknown, and says so; `--force-model` writes it anyway. The script checks that `.claude/settings.local.json` is ignored by Git and adds it to `.gitignore` when it is not: say so.
5. **Verify:** `claude plugin list` (the disabled plugins show as disabled; in each named project folder `claude plugin list` shows them enabled) and `machine-setup.mjs status` again: every env line `ok`, except `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` stays `SET` on a Claude Code older than 2.1.257 (say so: it is written after an update).
6. **Report:** what changed, the backup paths, and that it takes effect in **new** sessions (restart Claude Code or `/reload-plugins`). Also: one card = one session, `/clear` or a new session after `/devflow:handoff`, few sessions at once.
