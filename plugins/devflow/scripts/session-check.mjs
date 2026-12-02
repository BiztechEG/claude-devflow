#!/usr/bin/env node
/**
 * SessionStart hook of the devflow plugin (hooks/hooks.json), in every project where the plugin is enabled.
 * Silent when all is well. Otherwise it prints one JSON line whose systemMessage the user sees, naming what is
 * over budget and the command that fixes it:
 *   - the project's instruction files (CLAUDE.md, CLAUDE.local.md and their @imports) or its auto memory index
 *     (~/.claude/projects/<project>/memory/MEMORY.md) over the budget → /devflow:slim
 *   - the user settings lack the subagent model or a bounded auto-compact window → /devflow:machine-setup
 *   - a devflow project whose board cards changed after NEXT.md was last written (maybe a skipped
 *     hand-off) → /devflow:handoff (it cannot run /clear itself: the user does that after the hand-off)
 * It only reads: it never edits a file. Nothing reaches Claude's context (no plain stdout).
 * Off: "sessionCheck": false in ~/.claude/devflow.json. Node 18+, no packages, no child processes (fast).
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkProject, memoryFileOf, configDir } from '../template/core/tools/checks/context-budget.mjs';

const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

export const WANTED_ENV = {
  CLAUDE_CODE_SUBAGENT_MODEL: 'sonnet',
  CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1',
  CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000',
};

/** What is missing from the machine settings: a list of short labels. */
export function missingSettings(env) {
  const out = [];
  if (!env.CLAUDE_CODE_SUBAGENT_MODEL) out.push('subagent model');
  const w = Number(String(env.CLAUDE_CODE_AUTO_COMPACT_WINDOW ?? '').replace(/k$/i, '000'));
  if (!Number.isInteger(w) || w < 100000 || w > 200000) out.push('auto-compact window');
  return out;
}

// A card file written this long after NEXT.md suggests a skipped hand-off. Only a hint: a checkout that changes cards
// but not NEXT.md gives the same picture, so the message says "maybe".
const HANDOFF_SLACK_MS = 10 * 60 * 1000;

/**
 * In a devflow project: why a hand-off may be due (NEXT.md missing, or a card newer than it), or null. Cards are the
 * files the board reads (*.md not starting with "_"); other files, and times in the future (clock skew), are ignored.
 */
export function handoffDue(dir, now = Date.now()) {
  const cards = join(dir, 'docs', 'board', 'cards');
  if (!existsSync(join(dir, '.project', 'config.json')) || !existsSync(cards) || !statSync(cards).isDirectory()) return null;
  const next = join(dir, 'NEXT.md');
  if (!existsSync(next)) return 'NEXT.md is missing';
  const nextTime = statSync(next).mtimeMs;
  let newest = 0;
  let name = null;
  for (const n of readdirSync(cards)) {
    if (!n.endsWith('.md') || n.startsWith('_')) continue;
    let st;
    try { st = statSync(join(cards, n)); } catch { continue; }
    if (!st.isFile() || st.mtimeMs > now + HANDOFF_SLACK_MS) continue;
    if (st.mtimeMs > newest) { newest = st.mtimeMs; name = n; }
  }
  return newest - nextTime > HANDOFF_SLACK_MS
    ? `cards changed after NEXT.md was last written (${name}): if the last session ended without a hand-off, run it now`
    : null;
}

export function sessionMessage(projectDir) {
  const cfgDir = configDir();
  const prefs = readJson(join(cfgDir, 'devflow.json')) ?? {};
  if (prefs.sessionCheck === false) return null;

  const parts = [];
  const memoryFile = memoryFileOf(projectDir, readdirSync);
  const rows = checkProject(projectDir, { memoryFile }).filter((r) => r.level !== 'ok' && r.key !== 'next');
  const k = (t) => `~${Math.round(t / 100) / 10}k tokens`;
  for (const r of rows) {
    const what = r.key === 'memory' ? 'MEMORY.md' : r.files.length > 1 ? `${r.files[0].rel} (+${r.files.length - 1} more)` : r.name;
    parts.push(`${what} ${r.size.lines} lines, ${k(r.size.tokens)} (budget ${r.budget.warnLines} lines / ${r.budget.warnKB} KB)`);
  }
  const fixFiles = rows.length ? ' → /devflow:slim' : '';

  const settings = readJson(join(cfgDir, 'settings.json')) ?? {};
  const env = { ...(settings.env ?? {}) };
  for (const key of Object.keys(WANTED_ENV)) if (env[key] === undefined && process.env[key] !== undefined) env[key] = process.env[key];
  const missing = missingSettings(env);

  let due = null;
  try { due = handoffDue(projectDir); } catch { due = null; }

  if (!rows.length && !missing.length && !due) return null;
  const msg = [];
  if (due) msg.push(`${due} → /devflow:handoff`);
  if (rows.length) msg.push(`${parts.join('; ')}${fixFiles}`);
  if (missing.length) msg.push(`settings lack ${missing.join(', ')} → /devflow:machine-setup`);
  return `devflow: ${msg.join(' · ')} (mute: "sessionCheck": false in ~/.claude/devflow.json)`;
}

// Run as the hook: read the event from stdin, answer on stdout. Any error stays silent: a hook must never block a session.
const norm = (p) => { const r = resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
if (process.argv[1] && norm(fileURLToPath(import.meta.url)) === norm(process.argv[1])) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { input += c; });
  process.stdin.on('end', () => {
    try {
      const event = input.trim() ? JSON.parse(input) : {};
      const dir = process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd();
      if (!existsSync(dir)) return;
      const message = sessionMessage(dir);
      if (message) process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
    } catch { /* silent */ }
  });
}
