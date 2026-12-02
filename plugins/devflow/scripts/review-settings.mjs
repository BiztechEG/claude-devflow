#!/usr/bin/env node
/**
 * Shows or changes the review settings of a project (.project/config.json → reviewer) and keeps the CLAUDE.md
 * review rule (between <!-- review --> and <!-- /review -->) in step. Used by /devflow:review-settings.
 *
 *   node review-settings.mjs [show]                       [--target <dir>] [--json]
 *   node review-settings.mjs on|required|optional|off     [--target <dir>] [--dry-run]
 *   node review-settings.mjs tool codex|opencode|agents|none   (none = off)
 *   node review-settings.mjs model <name>|default         (default = the tool's own model)
 *   Add --global to show or change the defaults for NEW projects instead (~/.claude/settings.json →
 *   pluginConfigs["devflow@biztech"].options, backed up before writing). Existing projects are not changed.
 *
 * Node 18+, no packages.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { POLICIES, TOOLS, policyOf, ruleBlock, RULE_RE, OLD_RULE_RE } from './review-policy.mjs';
import { reviewDefaults, mergeInto, userSettingsFile, PLUGIN_ID } from './user-settings.mjs';

const argv = process.argv.slice(2);
const fail = (m) => { console.error(`✕ ${m}`); process.exit(1); };
const val = (n) => { const i = argv.indexOf(`--${n}`); return i === -1 ? undefined : argv[i + 1]; };
const has = (n) => argv.includes(`--${n}`);
const words = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--target');
const [cmd = 'show', arg] = words;
const global = has('global');
const dryRun = has('dry-run');

// The change asked for, as a partial reviewer object: { policy } / { tool } / { model }.
let change = null;
if (['on', 'required', 'optional', 'off'].includes(cmd)) change = { policy: cmd === 'on' ? 'required' : cmd };
else if (cmd === 'tool') {
  if (arg === 'none') change = { policy: 'off' };
  else if (TOOLS.includes(arg)) change = { tool: arg };
  else fail(`tool needs one of: ${TOOLS.join(' | ')} | none.`);
} else if (cmd === 'model') {
  if (!arg) fail('model needs a name, or "default" for the tool\'s own model.');
  change = { model: arg === 'default' ? null : arg };
} else if (cmd !== 'show') fail(`Unknown command "${cmd}". Use show | on | off | required | optional | tool <name> | model <name>|default.`);

// ─── Machine defaults for new projects ───────────────────────────────────────
if (global) {
  // The defaults exactly as a new project would get them (plugin options, then devflow.json, then built in).
  let resolved;
  try { resolved = reviewDefaults(); } catch (e) { fail(e.message); }
  const now = resolved.review;
  if (!change) {
    if (has('json')) console.log(JSON.stringify({ ...now, from: resolved.from, ignored: resolved.ignored }, null, 2));
    else {
      console.log(`Defaults for new projects: policy ${now.policy} · tool ${now.tool} · model ${now.model ?? "the tool's default"}`);
      console.log(`  from ${userSettingsFile()} → pluginConfigs["${PLUGIN_ID}"].options${resolved.from.defaultsFile ? `, then ${resolved.from.defaultsFile}` : ''}, then the built-in defaults`);
      for (const i of resolved.ignored) console.log(`  ! ignored (not a valid choice): ${i}`);
    }
    process.exit(0);
  }
  const patch = {};
  if ('policy' in change) patch.review_policy = change.policy;
  if ('tool' in change) patch.reviewer = change.tool;
  // "" = the tool's own model; it also wins over defaultReviewerModel in devflow.json.
  if ('model' in change) patch.reviewer_model = change.model ?? '';
  const after = { ...now, ...change };
  console.log(`${dryRun ? '[dry run] ' : ''}defaults for new projects: policy ${now.policy} → ${after.policy} · tool ${now.tool} → ${after.tool} · model ${now.model ?? 'default'} → ${after.model ?? 'default'}`);
  if (dryRun) process.exit(0);
  try {
    const { backup } = mergeInto(userSettingsFile(), { pluginConfigs: { [PLUGIN_ID]: { options: patch } } });
    console.log(`✔ ${userSettingsFile()} merged${backup ? ` (backup: ${backup})` : ' (new file)'}. Existing projects keep their own settings.`);
  } catch (e) { fail(e.message); }
  process.exit(0);
}

// ─── One project ─────────────────────────────────────────────────────────────
const root = resolve(val('target') ?? '.');
const cfgFile = join(root, '.project', 'config.json');
if (!existsSync(cfgFile)) fail(`${root} is not a project made with devflow (no .project/config.json).`);
let cfg;
try { cfg = JSON.parse(readFileSync(cfgFile, 'utf8')); } catch (e) { fail(`${cfgFile} is not valid JSON (${e.message}).`); }
const before = { ...(cfg.reviewer ?? {}) };
const beforePolicy = policyOf(before);

const describe = (r) => `policy ${policyOf(r)} · tool ${r.tool === 'none' || !r.tool ? 'codex' : r.tool} · model ${r.model ?? "the tool's default"}`;
const claudeFile = join(root, 'CLAUDE.md');
const claudeText = existsSync(claudeFile) ? readFileSync(claudeFile, 'utf8') : null;
const ruleState = claudeText === null ? 'no CLAUDE.md' : RULE_RE.test(claudeText) ? 'marked' : OLD_RULE_RE.test(claudeText) ? 'old line (no markers)' : 'missing';

if (!change) {
  const out = { tool: before.tool ?? 'codex', model: before.model ?? null, policy: beforePolicy, policySet: 'policy' in before || before.tool === 'none', claudeRule: ruleState };
  if (has('json')) { console.log(JSON.stringify(out, null, 2)); process.exit(0); }
  console.log(`Review in ${root}: ${describe(before)}`);
  if (!out.policySet) console.log('  (reviewer.policy is not set: treated as required)');
  console.log(`  CLAUDE.md rule: ${ruleState}`);
  process.exit(0);
}

// New reviewer object: tool "none" from older projects becomes codex with policy off, so turning review on works.
const after = { ...before, ...change };
if (after.tool === 'none' || !after.tool) after.tool = 'codex';
if (!('policy' in change)) after.policy = beforePolicy;
if (after.model === null) delete after.model;
const ordered = { tool: after.tool, ...(after.model ? { model: after.model } : {}), policy: after.policy };

console.log(`${dryRun ? '[dry run] ' : ''}review: ${describe(before)} → ${describe(ordered)}`);
const nextCfg = { ...cfg, reviewer: ordered };

// CLAUDE.md: replace the marked block, or the old one-line rule (adding the markers), or warn.
let nextClaude = claudeText;
let claudeNote;
if (claudeText === null) claudeNote = 'no CLAUDE.md: nothing to update there';
else if (RULE_RE.test(claudeText)) { nextClaude = claudeText.replace(RULE_RE, () => ruleBlock(ordered)); claudeNote = 'CLAUDE.md review rule updated'; }
else if (OLD_RULE_RE.test(claudeText)) { nextClaude = claudeText.replace(OLD_RULE_RE, () => ruleBlock(ordered)); claudeNote = 'CLAUDE.md: the old review line replaced by the marked rule'; }
else claudeNote = `CLAUDE.md has no review rule (no "<!-- review -->" block and no "- **Independent review" line): add this under the hard rules by hand:\n${ruleBlock(ordered)}`;

if (!dryRun) {
  writeFileSync(cfgFile, `${JSON.stringify(nextCfg, null, 2)}\n`);
  if (nextClaude !== claudeText) writeFileSync(claudeFile, nextClaude);
}
console.log(`${dryRun ? '  would write' : '✔'} .project/config.json → reviewer`);
console.log(`${dryRun ? '  ' : claudeNote.startsWith('CLAUDE.md has no') ? '! ' : '✔ '}${claudeNote}`);
if (ordered.policy !== beforePolicy) console.log(`Next: record the policy change (${beforePolicy} → ${ordered.policy}) as an ADR with /devflow:decision.`);
else if ((before.model ?? null) !== (ordered.model ?? null) || (before.tool ?? 'codex') !== ordered.tool) console.log('Next: a [note] line in the card in progress (or PM-01) saying what changed.');
if (ordered.policy !== 'off' && ordered.tool === 'opencode') console.log('Note: opencode spends API money; ask before each run.');
