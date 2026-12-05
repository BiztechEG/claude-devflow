#!/usr/bin/env node
/**
 * /devflow:doctor: checks this machine and the devflow project in the target folder, and names the command that
 * fixes each problem. It only reads: no file is written, no setting changed.
 *
 *   node doctor.mjs [--target <dir>] [--json] [--no-tools]
 *
 * Machine: Node, Claude Code on PATH, the user settings (subagent model, auto-compact window, FORCE on an old
 * Claude Code, CLAUDE_CODE_EFFORT_LEVEL, saved effort levels), ~/.claude/devflow.json and its review defaults.
 * Project (when the target has .project/config.json): the config, the kit tools against this kit (/devflow:update),
 * the context budget (/devflow:slim), NEXT.md and a missed hand-off (/devflow:handoff), the board (--check), the review
 * settings and the reviewer on PATH (/devflow:review-settings), Git.
 * --no-tools skips the checks that start other programs (claude, git, codex, opencode, the board): fast, for tests.
 * Rows are OK, WARN, FAIL or INFO; exit 1 when a row is FAIL. Node 18+, no packages.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT_VERSION, KIT_PROCESS, SESSIONS_RE, readRecord, toolStates } from './kit-tools.mjs';
import { checkProject, memoryFileOf } from '../template/core/tools/checks/context-budget.mjs';
import { policyOf, RULE_RE } from './review-policy.mjs';
import { readSettings, userSettingsFile, readDefaults, reviewDefaults } from './user-settings.mjs';
import { missingSettings, WANTED_ENV, handoffDue } from './session-check.mjs';
import { claude, versionOf, atLeast, MIN_FORCE } from './claude-cli.mjs';
import { codexHomes, isDir } from '../template/core/tools/review/usage.mjs';

const argv = process.argv.slice(2);
const usage = 'Options: --target <dir> --json --no-tools';
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--target') {
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) { console.error(`✕ --target needs a folder. ${usage}`); process.exit(2); }
    i++; continue;
  }
  if (!['--json', '--no-tools'].includes(argv[i])) { console.error(`✕ Unknown argument "${argv[i]}". ${usage}`); process.exit(2); }
}
const ti = argv.indexOf('--target');
const target = resolve(ti === -1 ? '.' : argv[ti + 1]);
const tools = !argv.includes('--no-tools');

const row = (level, text, fix) => ({ level, text, ...(fix ? { fix } : {}) });
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 30000, ...opts });
// A JSON object: not null, an array, a string or a number.
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const firstLine = (r) => (r.error?.message || r.stderr || r.stdout || `exit ${r.status}`).trim().split(/\r?\n/)[0];

// ─── Machine ────────────────────────────────────────────────────────────────
function machine() {
  const rows = [];
  const major = Number(process.versions.node.split('.')[0]);
  rows.push(major >= 18 ? row('ok', `Node ${process.versions.node}`) : row('fail', `Node ${process.versions.node}: the kit needs Node 18 or later`, 'install Node 18+'));

  let version = null;
  if (tools) {
    const raw = claude(['--version'], 20000);
    version = versionOf(raw);
    rows.push(raw ? row('ok', `Claude Code ${raw.trim()}`) : row('warn', 'claude not found on PATH (the version checks are skipped)', 'install Claude Code, or add it to PATH'));
  }

  let user = {};
  try { user = readSettings(userSettingsFile()); } catch (e) { rows.push(row('fail', e.message, `fix ${userSettingsFile()} by hand`)); }
  if (!isObj(user)) { rows.push(row('fail', `${userSettingsFile()} is not a JSON object`, 'fix it by hand')); user = {}; }
  for (const k of ['env', 'modelSettings']) if (user[k] !== undefined && !isObj(user[k])) rows.push(row('fail', `${userSettingsFile()}: "${k}" is not an object`, 'fix it by hand'));
  const env = { ...(isObj(user.env) ? user.env : {}) };
  for (const key of [...Object.keys(WANTED_ENV), 'CLAUDE_CODE_EFFORT_LEVEL']) if (env[key] === undefined && process.env[key] !== undefined) env[key] = process.env[key];
  const missing = missingSettings(env);
  rows.push(missing.length
    ? row('warn', `settings lack ${missing.join(', ')}`, '/devflow:machine-setup')
    : row('ok', `subagent model ${env.CLAUDE_CODE_SUBAGENT_MODEL} · auto-compact window ${env.CLAUDE_CODE_AUTO_COMPACT_WINDOW}`));
  if (env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE && version && !atLeast(version, MIN_FORCE)) {
    rows.push(row('warn', `CLAUDE_CODE_SUBAGENT_MODEL_FORCE is set, but Claude Code ${version.join('.')} ignores it (needs ${MIN_FORCE.join('.')}+)`, 'update Claude Code'));
  }
  if (env.CLAUDE_CODE_EFFORT_LEVEL) {
    rows.push(row('warn', `CLAUDE_CODE_EFFORT_LEVEL=${env.CLAUDE_CODE_EFFORT_LEVEL} wins over every other effort level: devflow:deep, devflow:quick and the commands' own levels do nothing`, 'remove it from env (settings.json or the shell)'));
  }
  const saved = Object.entries(isObj(user.modelSettings) ? user.modelSettings : {}).filter(([, v]) => v?.effortLevel).map(([k, v]) => `${k} ${v.effortLevel}`);
  rows.push(row('info', `effort saved: ${user.effortLevel ? `top-level ${user.effortLevel}` : 'no top-level'}${saved.length ? ` · ${saved.join(', ')}` : ''} (a default of medium: /devflow:machine-setup)`));

  try {
    const d = readDefaults();
    const rd = reviewDefaults();
    rows.push(row('ok', `new projects: review ${rd.review.policy} · ${rd.review.tool}${rd.review.model ? ` · ${rd.review.model}` : ''}${d.exists ? ` (${d.file})` : ''}`));
    for (const i of rd.ignored) rows.push(row('warn', `ignored review default: ${i}`, '/devflow:review-settings --global'));
    if (d.data.sessionCheck === false) rows.push(row('info', 'the start-of-session check is off ("sessionCheck": false)'));
  } catch (e) { rows.push(row('fail', e.message, 'fix the file by hand')); }

  // Several Codex accounts (tools/review/usage.mjs): only folder names, never auth.json.
  const ch = codexHomes();
  if (ch.problem) rows.push(row('warn', ch.problem, 'list the Codex account folders in CODEX_HOMES or as "codexHomes" in ~/.claude/devflow.json'));
  if (ch.from !== 'default' && ch.from !== 'CODEX_HOME') {
    rows.push(row('info', `Codex accounts: ${ch.homes.length} (${ch.from === 'CODEX_HOMES' ? 'CODEX_HOMES' : '"codexHomes" in devflow.json'}): ${ch.homes.join(', ')}`));
    for (const h of ch.homes) {
      if (!isDir(h)) rows.push(row('warn', `Codex account folder not found (or not a folder): ${h}`, `CODEX_HOME=${h} codex login, or fix the list`));
    }
  }
  return rows;
}

// ─── Project ────────────────────────────────────────────────────────────────
function project(dir) {
  const rows = [];
  let cfg;
  try { cfg = JSON.parse(readFileSync(join(dir, '.project', 'config.json'), 'utf8')); } catch (e) {
    return [row('fail', `.project/config.json is not valid JSON (${e.message})`, 'fix it by hand')];
  }
  if (!isObj(cfg)) return [row('fail', '.project/config.json is not a JSON object', 'fix it by hand')];

  // Kit tools and the process.md block, as /devflow:update sees them.
  try {
    const record = readRecord(dir);
    const states = toolStates(dir, record);
    const n = (...s) => states.filter((r) => s.includes(r.state)).length;
    const kitBlock = existsSync(KIT_PROCESS) ? readFileSync(KIT_PROCESS, 'utf8').match(SESSIONS_RE)?.[0] : null;
    const proc = join(dir, 'docs', 'process.md');
    const procBehind = !!kitBlock && existsSync(proc) && readFileSync(proc, 'utf8').match(SESSIONS_RE)?.[0] !== kitBlock;
    const from = record.version ?? 'not recorded';
    if (n('add', 'update') || procBehind) {
      rows.push(row('warn', `kit tools behind: project ${from} → kit ${KIT_VERSION} (${n('add', 'update')} file(s) to write${procBehind ? ', docs/process.md block' : ''})`, '/devflow:update'));
    } else rows.push(row('ok', `kit tools current (${KIT_VERSION})`));
    if (n('changed', 'unknown')) rows.push(row('info', `${n('changed', 'unknown')} tool file(s) differ from the kit (edited here, or no record): /devflow:update lists them`));
  } catch (e) { rows.push(row('fail', e.message, 'fix or delete .project/kit.json')); }

  // Context budget.
  let memoryFile = null;
  try { memoryFile = memoryFileOf(dir); } catch { memoryFile = null; }
  let budget = [];
  try { budget = checkProject(dir, { memoryFile }); } catch (e) { rows.push(row('warn', `context budget: could not measure (${e.message})`)); }
  if (!existsSync(join(dir, 'CLAUDE.md'))) rows.push(row('warn', 'no CLAUDE.md in the project root'));
  for (const b of budget) rows.push(row(b.level, b.text, b.level === 'ok' ? undefined : '/devflow:slim'));

  // NEXT.md and a missed hand-off.
  try {
    const due = handoffDue(dir);
    if (due) rows.push(row('warn', due, '/devflow:handoff, then /clear'));
  } catch (e) { rows.push(row('warn', `hand-off check: could not read docs/board/cards or NEXT.md (${e.message})`)); }

  // The board.
  const board = join(dir, 'tools', 'board', 'build-board.mjs');
  if (!existsSync(board)) rows.push(row('fail', 'tools/board/build-board.mjs is missing', '/devflow:update'));
  else if (tools) {
    const r = run(process.execPath, [board, '--check'], { cwd: dir });
    const warnings = (r.stdout ?? '').split(/\r?\n/).filter((l) => l.startsWith('  - ')).map((l) => l.slice(4));
    if (r.status === 0) rows.push(row('ok', 'board: no warnings'));
    else if (r.status === 1 && warnings.length) rows.push(row('warn', `board: ${warnings.length} warning(s): ${warnings.slice(0, 3).join(' | ')}${warnings.length > 3 ? ' | …' : ''}`, 'node tools/board/build-board.mjs --check, then fix the cards'));
    else rows.push(row('fail', `board: build-board.mjs failed (${(r.stderr || r.stdout || r.error?.message || '').trim().split(/\r?\n/)[0]})`, 'node tools/board/build-board.mjs'));
  }

  // Review.
  let rv = cfg.reviewer ?? {};
  if (!isObj(rv)) { rows.push(row('fail', '.project/config.json: "reviewer" is not an object', 'fix it by hand, then /devflow:review-settings')); rv = {}; }
  const policy = policyOf(rv);
  const claudeMd = existsSync(join(dir, 'CLAUDE.md')) ? readFileSync(join(dir, 'CLAUDE.md'), 'utf8') : '';
  const tool = rv.tool ?? 'codex';
  let found = '';
  if (tools && policy !== 'off' && ['codex', 'opencode'].includes(tool)) {
    const ok = run(tool, ['--version'], { shell: process.platform === 'win32', timeout: 20000 }).status === 0;
    found = ok ? ' (found)' : '';
    if (!ok) rows.push(row('warn', `${tool} not found on PATH: /devflow:review cannot run it`, `install ${tool}, or /devflow:review-settings tool agents`));
  }
  rows.push(row('ok', `review: ${policy} · ${tool}${found}${rv.model ? ` · ${rv.model}` : ''}`));
  if (!('policy' in rv) && rv.tool !== 'none') rows.push(row('warn', 'reviewer.policy not set (treated as required)', '/devflow:review-settings'));
  if (claudeMd && !RULE_RE.test(claudeMd)) rows.push(row('warn', 'CLAUDE.md has no marked review rule (<!-- review -->)', '/devflow:review-settings'));
  if (claudeMd && !/devflow:deep/.test(claudeMd)) rows.push(row('info', 'CLAUDE.md has no effort rule (devflow:deep / devflow:quick): Claude picks them less often', '/devflow:update offers the line'));

  // Git.
  if (tools) {
    // --no-optional-locks: git status must not refresh .git/index (doctor only reads).
    const git = (args) => run('git', ['--no-optional-locks', ...args], { cwd: dir });
    const inside = git(['rev-parse', '--is-inside-work-tree']);
    if (inside.error?.code === 'ENOENT') rows.push(row('warn', 'git not found on PATH', 'install Git'));
    else if (inside.status === 0 && inside.stdout.trim() === 'true') {
      const st = git(['status', '--porcelain']);
      if (st.status !== 0 || st.error) rows.push(row('warn', `git status failed: ${firstLine(st)}`));
      else {
        const changes = st.stdout.split(/\r?\n/).filter(Boolean).length;
        rows.push(changes ? row('info', `git: ${changes} uncommitted change(s)`) : row('ok', 'git: clean'));
      }
    } else if (/not a git repository/i.test(inside.stderr ?? '')) rows.push(row('warn', 'not a Git repository', 'git init'));
    else rows.push(row('warn', `git could not read the folder: ${firstLine(inside)}`));
  }
  return rows;
}

const isProject = existsSync(join(target, '.project', 'config.json'));
const report = {
  kit: KIT_VERSION,
  machine: machine(),
  project: isProject ? { dir: target, rows: project(target) } : null,
};
const all = [...report.machine, ...(report.project?.rows ?? [])];
report.counts = Object.fromEntries(['fail', 'warn', 'ok', 'info'].map((l) => [l, all.filter((r) => r.level === l).length]));

if (argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const line = (r) => `  ${r.level.toUpperCase().padEnd(5)} ${r.text}${r.fix ? `  → ${r.fix}` : ''}`;
  console.log(`devflow doctor · kit ${KIT_VERSION}`);
  console.log('Machine');
  for (const r of report.machine) console.log(line(r));
  if (report.project) {
    console.log(`Project ${target}`);
    for (const r of report.project.rows) console.log(line(r));
  } else console.log(`Project: ${target} is not a devflow project (no .project/config.json); only the machine was checked.`);
  const c = report.counts;
  console.log(`\nResult: ${c.fail} FAIL · ${c.warn} WARN · ${c.ok} OK${c.fail ? ' (fix the FAIL lines first)' : c.warn ? '' : ' · all good'}`);
}
process.exit(report.counts.fail ? 1 : 0);
