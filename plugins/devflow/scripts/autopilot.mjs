#!/usr/bin/env node
/**
 * devflow autopilot (optional): works through ready cards with no one at the keyboard. Every step is a
 * real fresh Claude Code session (`claude --bg --remote-control`), so the supervisor answers questions,
 * permission prompts and the merge question from the Claude app. Started by /devflow:autopilot, never
 * by Claude on its own. Each card takes two sessions: the card (branch, work, tests, commit), then its
 * review (pull request, review, triage, fixes, merge after the supervisor's yes). The run ends with a
 * hand-off session.
 *
 *   node autopilot.mjs plan   [--project <dir>] [--max N] [--cards A,B] [--json]   preflight + the cards a run takes
 *   node autopilot.mjs start  [--project <dir>] --cards A,B [--model <m>]          start the run in the background
 *   node autopilot.mjs status [--project <dir>] [--json]
 *   node autopilot.mjs stop   [--project <dir>]                                     finish the current step, then stop
 *   node autopilot.mjs run    [--project <dir>]                                     the run itself (started by start)
 *
 * Files (ignored by Git): .project/autopilot/ — state.json, run.log, report.md, settings.json (passed with
 * --settings to every session), the step prompts and the markers the sessions write when they finish.
 * Settings: .project/config.json → autopilot { maxCards, sizes, model, push, waitHours } (docs/conventions.md §2).
 * Node 18+, no packages.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, rmSync, openSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claude, versionOf, atLeast } from './claude-cli.mjs';

const SELF = fileURLToPath(import.meta.url);
const WIN = process.platform === 'win32';
/** The Claude Code version the run was tried on (background sessions with Remote Control). */
export const MIN_AUTOPILOT = [2, 1, 337];
const POLL_MS = Number(process.env.DEVFLOW_AUTOPILOT_POLL_MS) || 20000;
/** Extra wait after a limit's reset time (tests shorten it). */
const MARGIN_MS = Number(process.env.DEVFLOW_AUTOPILOT_MARGIN_MS ?? 120000);
const DEFAULTS = { maxCards: 3, sizes: ['S', 'M'], model: null, push: 'ask', waitHours: 12 };

// ─── Arguments and project ──────────────────────────────────────────────────

const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (name) => { const i = argv.indexOf(name); return i > 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
const flag = (name) => argv.includes(name);

function findRoot(start) {
  let d = resolve(start);
  for (;;) {
    if (existsSync(join(d, '.project', 'config.json'))) return d;
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

const ROOT = findRoot(opt('--project') ?? process.cwd());
const DIR = ROOT ? join(ROOT, '.project', 'autopilot') : null;
const F = DIR && {
  state: join(DIR, 'state.json'), log: join(DIR, 'run.log'), report: join(DIR, 'report.md'),
  settings: join(DIR, 'settings.json'), stop: join(DIR, 'stop'), lock: join(DIR, 'lock'),
};

const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const config = () => readJson(join(ROOT, '.project', 'config.json')) ?? {};

/** The run settings: config.autopilot over the defaults; unknown or bad values fall back with a note. */
export function settingsOf(cfg, notes = []) {
  const a = cfg?.autopilot ?? {};
  const s = { ...DEFAULTS };
  if (Number.isInteger(a.maxCards) && a.maxCards > 0) s.maxCards = a.maxCards; else if (a.maxCards !== undefined) notes.push('autopilot.maxCards is not a positive whole number');
  if (Array.isArray(a.sizes) && a.sizes.length && a.sizes.every((x) => ['S', 'M', 'L', 'XL'].includes(x))) s.sizes = a.sizes; else if (a.sizes !== undefined) notes.push('autopilot.sizes must list S, M, L or XL');
  if (typeof a.model === 'string' && /^[\w.\-[\]]+$/.test(a.model)) s.model = a.model; else if (a.model != null) notes.push('autopilot.model is not a model name');
  if (['ask', 'never'].includes(a.push)) s.push = a.push; else if (a.push !== undefined) notes.push('autopilot.push must be "ask" or "never"');
  if (typeof a.waitHours === 'number' && a.waitHours > 0) s.waitHours = a.waitHours; else if (a.waitHours !== undefined) notes.push('autopilot.waitHours is not a positive number');
  return s;
}

// ─── Tools: git, board, claude ──────────────────────────────────────────────

const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', windowsHide: true });

function board() {
  const r = spawnSync(process.execPath, [join(ROOT, 'tools', 'board', 'build-board.mjs'), '--json', '--merged-only'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  try { return JSON.parse(r.stdout); } catch { return null; }
}

// On Windows `claude` is a .cmd shim, which needs a shell: every argument is checked and quoted.
const UNSAFE = /["%!^&|<>\r\n]/;
const winArg = (a) => (/^[\w.\/:=@,+\\-]+$/.test(a) ? a : `"${a}"`);
function claudeRun(args, timeout = 120000) {
  for (const a of args) if (UNSAFE.test(a)) throw new Error(`unsafe argument for claude: ${a}`);
  const r = spawnSync('claude', WIN ? args.map(winArg) : args, { cwd: ROOT, encoding: 'utf8', shell: WIN, timeout, windowsHide: true });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');

function agents() {
  const r = claudeRun(['agents', '--json', '--all'], 60000);
  try { return JSON.parse(r.out.slice(r.out.indexOf('['))); } catch { return null; }
}

// ─── Plan (preflight) ───────────────────────────────────────────────────────

/** Preflight and the cards a run would take, in board order. problems: reasons the run cannot start. */
export function plan({ max, cards } = {}) {
  const problems = [];
  const notes = [];
  if (!ROOT) return { problems: ['not inside a devflow project (no .project/config.json found)'], cards: [], notes };
  const s = settingsOf(config(), notes);
  const v = versionOf(claude(['--version']));
  if (!v) problems.push('claude is not on PATH');
  else if (!atLeast(v, MIN_AUTOPILOT)) problems.push(`Claude Code ${v.join('.')} is older than ${MIN_AUTOPILOT.join('.')}, the version the autopilot was tried on: update it`);
  if (git('rev-parse', '--is-inside-work-tree').stdout?.trim() !== 'true') problems.push('the project is not a Git repository');
  else {
    const branch = git('branch', '--show-current').stdout.trim();
    if (branch !== 'main') problems.push(`the current branch is "${branch}", not main`);
    const dirty = git('status', '--porcelain').stdout.split('\n').filter((l) => l.trim() && !/\.project\/autopilot\//.test(l));
    if (dirty.length) problems.push(`the working tree is not clean (${dirty.length} changed file${dirty.length > 1 ? 's' : ''}): commit or stash first`);
  }
  const b = board();
  if (!b) { problems.push('the board tool has no --json: run /devflow:update first'); return { problems, cards: [], notes, settings: s }; }
  if (b.warnings.length) problems.push(`the board has ${b.warnings.length} warning(s): node tools/board/build-board.mjs --check`);
  if (b.current.length) problems.push(`card(s) in progress: ${b.current.join(', ')}; finish them by hand first`);
  const st = readJson(F.state);
  if (['starting', 'running'].includes(st?.status) && alive(st.pid)) problems.push(`a run is already going (pid ${st.pid}): /devflow:autopilot status`);
  // A session an earlier run left open (waiting on the supervisor) works in this same folder.
  const open = (st?.open ?? []).filter((o) => agents()?.some((a) => a.id === o.id));
  if (open.length) problems.push(`session(s) left open by the last run: ${open.map((o) => `${o.name} (${o.id})`).join(', ')}; answer them, or \`claude stop <id>\` and \`claude rm <id>\``);
  const want = cards ? new Set(cards) : null;
  const byId = new Map(b.cards.map((c) => [c.id, c]));
  const skipped = [];
  const chosen = [];
  const limit = Math.min(max ?? s.maxCards, s.maxCards);
  // In board order; a card's open dependencies must all be cards this run takes before it.
  for (const id of b.queue) {
    const c = byId.get(id);
    if (want && !want.has(id)) continue;
    const missing = c.waitingOn.filter((d) => !chosen.some((x) => x.id === d));
    if (c.status !== 'todo') skipped.push(`${id}: status ${c.status}`);
    else if (!s.sizes.includes(c.size)) skipped.push(`${id}: size ${c.size} (autopilot.sizes: ${s.sizes.join(', ')})`);
    else if (missing.length) skipped.push(`${id}: waits on ${missing.join(', ')}, which this run does not take before it`);
    else if (chosen.length < limit) chosen.push({ id, title: c.title, size: c.size, priority: c.priority, ready: c.ready, waitingOn: c.waitingOn });
  }
  if (want) for (const id of want) if (!b.queue.includes(id)) skipped.push(`${id}: ${byId.has(id) ? `not ready or not next (status ${byId.get(id).status}${byId.get(id).waitingOn.length ? `, waits on ${byId.get(id).waitingOn.join(', ')}` : ''})` : 'no such card'}`);
  if (want) for (const id of want) if (!chosen.some((c) => c.id === id) && !skipped.some((x) => x.startsWith(`${id}:`))) skipped.push(`${id}: over the cap of ${limit}`);
  if (!chosen.length) problems.push('no card the autopilot can take (ready, status todo, size allowed)');
  return { problems, cards: chosen, skipped, notes, settings: s };
}

// ─── Run state ──────────────────────────────────────────────────────────────

function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
let STATE = null;
const save = () => writeFileSync(F.state, `${JSON.stringify(STATE, null, 2)}\n`);
const log = (m) => console.log(`${now()} ${m}`);
const report = (m) => appendFileSync(F.report, `- ${now()} ${m}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One run per project: the lock file is created only if it does not exist (or its process is gone). */
function takeLock(runId) {
  const body = JSON.stringify({ runId, pid: process.pid });
  for (let i = 0; i < 2; i++) {
    try { writeFileSync(F.lock, body, { flag: 'wx' }); return true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    const l = readJson(F.lock);
    if (l && alive(l.pid)) return false;
    rmSync(F.lock, { force: true });
  }
  return false;
}

/** Keeps .project/autopilot/ out of Git even in projects made before the template ignored it. */
function ignoreRunFolder() {
  if (git('check-ignore', '-q', '.project/autopilot/state.json').status === 0) return;
  const ex = git('rev-parse', '--git-path', 'info/exclude').stdout.trim();
  if (!ex) return;
  const file = resolve(ROOT, ex);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${existsSync(file) && !readFileSync(file, 'utf8').endsWith('\n') ? '\n' : ''}.project/autopilot/\n`);
}

/** Settings every session of the run gets (--settings): no worktree of its own, no update mid-run, outward commands ask. */
function writeRunSettings(s) {
  const outward = ['Bash(git push*)', 'Bash(gh pr create*)', 'Bash(gh pr merge*)', 'Bash(tea pr*)', 'Bash(az repos pr*)'];
  const settings = {
    worktree: { bgIsolation: 'none' },
    env: { DISABLE_AUTOUPDATER: '1' },
    permissions: {
      allow: ['Write(./.project/autopilot/**)', 'Edit(./.project/autopilot/**)'],
      ...(s.push === 'never' ? { deny: outward } : { ask: outward }),
    },
  };
  writeFileSync(F.settings, `${JSON.stringify(settings, null, 2)}\n`);
}

// ─── Prompts ────────────────────────────────────────────────────────────────

const INTRO = 'You are one step of a devflow autopilot run that the supervisor started with /devflow:autopilot. They are away from the keyboard and answer from the Claude app: your AskUserQuestion calls and permission prompts reach their phone. Write to them in the reply language of CLAUDE.md.';

export function cardPrompt(c) {
  return `# devflow autopilot: card ${c.id}

${INTRO}

Do card ${c.id} ("${c.title}") and nothing else, the way CLAUDE.md and docs/process.md say:

1. Read NEXT.md and the card. If the card is unclear, or needs a decision only the supervisor can take, ask once with AskUserQuestion (recommended option first) and wait for the answer. Never take a supervisor decision yourself; if they will not decide now, finish with result "needs-supervisor".
2. Start it (/devflow:card start ${c.id}): status in-progress, a [start] log line, the branch ${c.id}-<slug> from main.
3. Do the work. Tests as docs/testing.md says; \`node tools/checks/run-checks.mjs\` must pass. If it still fails after three honest attempts, finish with result "failed" and the reason. Never remove or weaken a check in delivery.checks or lower the coverage floor; add a check there only when this card's criteria ask for it. Never skip hooks.
4. Finish it (/devflow:card done ${c.id}): every criterion checked (or moved, or not needed, with the reason), docs updated, the [done] log line (what was done, files, how to test), status review.
5. Commit on the card branch as \`${c.id}: <what was done>\`: the supervisor allowed commits on this card's branch when they started the run. Never commit on main. Do not push and do not open a pull request: the review step does that.
6. Work found on the way becomes a new card (/devflow:card new); it is not done here.
7. Last, write \`.project/autopilot/${c.id}.card.json\`, once, with nothing after it:
   {"card": "${c.id}", "step": "card", "result": "ok", "summary": "<one line>"}
   result: "ok" (card in review, committed), "needs-supervisor" (say what waits), "failed" (say why), or "limit" with "resetAt": "<ISO time>" when a usage limit stops you.

Do not run /devflow:handoff and do not suggest /clear: the run closes this session.
`;
}

export function reviewPrompt(c, s) {
  const push = s.push === 'never'
    ? 'never during the run: keep everything local (host or not, the supervisor pushes later); merge locally on main as /devflow:pr merge does for host `local`.'
    : 'each push and each pull request on the host only after asking the supervisor with AskUserQuestion and getting a yes; host `local` or not chosen: no push.';
  return `# devflow autopilot: review and merge of ${c.id}

${INTRO}

Card ${c.id} ("${c.title}") is in review on its branch (\`git branch --list "${c.id}-*"\`). Switch to that branch.

1. Pull request: /devflow:pr open ${c.id}. Commits on this branch are allowed by the run. Pushing and opening it on the host: ${push}
2. Review as reviewer.policy says (/devflow:review ${c.id}); with policy "optional", review now. Codex: when tools/review/usage.mjs shows too little room on every account, finish with result "limit" and "resetAt" (the earliest reset, ISO time). Triage every finding, fix the accepted ones, checks pass, commit \`${c.id}: review batch N fixes\`.
3. Supervisor decisions from the triage: one AskUserQuestion call, recommended option first, then record them as /devflow:review says.
4. Ask for the merge with AskUserQuestion: the question holds a short summary (what changed, how to test, the review counts, the checks result); options "Merge" and "Not now". On "Merge": /devflow:pr merge ${c.id} (that answer is the supervisor's approval in this conversation; any push follows the rule in step 1). On "Not now", or anything but a clear yes: result "declined".
5. Last, write \`.project/autopilot/${c.id}.review.json\`, once, with nothing after it:
   {"card": "${c.id}", "step": "review", "result": "ok", "summary": "<one line: merge commit, review batch and counts>"}
   result: "ok" (merged into main and you are back on main), "declined", "needs-supervisor", "failed", or "limit" with "resetAt".

Do not start another card and do not run /devflow:handoff.
`;
}

export function handoffPrompt(lines, reason) {
  return `# devflow autopilot: end of the run

${INTRO}

The run is over. What it did:
${lines.length ? lines.map((l) => `- ${l}`).join('\n') : '- nothing finished'}
Why it stopped: ${reason}

1. Make sure you are on main, then run /devflow:handoff. "Last session" names the autopilot run and its cards; "Waiting on the supervisor" says what the run left for them.
2. Commit the hand-off on main as \`docs: hand-off after the autopilot run\`, only the files /devflow:handoff changed: the supervisor's yes at the start of the run covers this one commit. Do not push.
3. End with a short summary for the supervisor: what was merged, what waits on them.
4. Last, write \`.project/autopilot/handoff.json\`: {"step": "handoff", "result": "ok", "summary": "<one line>"}.
`;
}

// ─── Sessions ───────────────────────────────────────────────────────────────

/** Starts a background session; returns its id, or throws with the reason. resume: a session id to continue. */
function startSession(name, prompt, s, resume = null) {
  const args = [...(resume ? ['--resume', resume] : []), '--bg', '-n', name, '--remote-control', name, '--settings', F.settings];
  if (s.model) args.push('--model', s.model);
  args.push(prompt);
  const r = claudeRun(args);
  const out = stripAnsi(r.out);
  if (/not trusted/i.test(out)) throw new Error(`the project folder is not trusted: run \`claude\` in ${ROOT} once and accept the trust prompt`);
  const m = out.match(/backgrounded\s*·\s*([0-9a-z]+)/i);
  if (!m) throw new Error(`claude --bg did not start a session: ${out.trim().split('\n').slice(-3).join(' | ')}`);
  STATE.open = [...(STATE.open ?? []).filter((o) => o.id !== m[1]), { id: m[1], name }];
  save();
  return m[1];
}

/** Stops and removes a session; throws if it is still working afterwards (the next step must not share the tree with it). */
function closeSession(id) {
  claudeRun(['stop', id], 60000);
  claudeRun(['rm', id], 60000);
  const still = agents()?.find((x) => x.id === id);
  if (still && still.state === 'working') throw new Error(`session ${id} is still working after claude stop and rm; stop it by hand`);
  STATE.open = (STATE.open ?? []).filter((o) => o.id !== id);
  save();
}

const LIMIT = /hit your (?:\w+ )?(?:session|usage|weekly) limit/i;

/** Milliseconds the wall clock of time zone tz is ahead of UTC at instant at; throws on an unknown zone. */
function zoneOffsetMs(tz, at) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at.getTime() / 1000) * 1000;
}

/**
 * "You've hit your session limit · resets 3:45pm" (or "usage limit"; an optional "(Area/City)" or "UTC" after
 * the time) → the reset time, or null when there is no limit text. A limit with a time it cannot read → one hour on.
 */
export function limitIn(text, from = new Date()) {
  const m = text.match(/hit your (?:\w+ )?(?:session|usage|weekly) limit[^\n]*?resets\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*\(([^)]+)\)|\s+(UTC|GMT)\b)?/i);
  const later = new Date(from.getTime() + 60 * 60000);
  if (!m) return LIMIT.test(text) ? later : null;
  let h = Number(m[1]);
  if (m[3]) h = (h % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return later;
  const tz = m[4] ?? m[5];
  if (!tz) {
    const t = new Date(from);
    t.setHours(h, min, 0, 0);
    if (t <= from) t.setDate(t.getDate() + 1);
    return t;
  }
  let off;
  try { off = zoneOffsetMs(tz, from); } catch { return later; }
  const wall = new Date(from.getTime() + off); // the zone's wall clock, read with the UTC getters
  let t = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate(), h, min) - off;
  if (t <= from.getTime()) t += 24 * 3600000;
  return new Date(t);
}

const RESULTS = ['ok', 'needs-supervisor', 'failed', 'limit', 'declined'];

/**
 * Runs one step in a fresh session and waits for its marker. The marker is the only "finished" signal
 * (a session's state is a judgement: a turn that ends with a suggestion shows as blocked).
 */
async function step(kind, card, prompt, s) {
  const marker = join(DIR, card ? `${card}.${kind}.json` : `${kind}.json`);
  const promptFile = join(DIR, card ? `${card}.${kind}.prompt.md` : `${kind}.prompt.md`);
  rmSync(marker, { force: true });
  writeFileSync(promptFile, prompt);
  const rel = relative(ROOT, promptFile).replace(/\\/g, '/');
  const relMarker = relative(ROOT, marker).replace(/\\/g, '/');
  const slug = (config().name ?? 'project').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'project';
  const name = `${slug} ${card ? `${card} ` : ''}${kind}`;
  let id = startSession(name, `Follow the instructions in ${rel}`, s);
  STATE.step = { kind, card, id, sessionId: agents()?.find((x) => x.id === id)?.sessionId ?? null, name, startedAt: now() };
  save();
  log(`${name}: session ${id} started`);
  let respawned = false;
  let lastWait = null;
  let badReads = 0;
  let limitsSeen = 0;
  // waitHours counts time the session is not working (waiting on the supervisor), not the work itself.
  let idleSince = Date.now();
  const waitMs = s.waitHours * 3600000;
  const waitLimit = async (at, what) => {
    const wait = Math.max(0, at.getTime() - Date.now()) + MARGIN_MS;
    if (wait > waitMs) return { result: 'limit', summary: `${what} until ${at.toISOString()}, past autopilot.waitHours; session ${id} left open` };
    log(`${name}: ${what}; waiting until ${new Date(Date.now() + wait).toISOString()}`);
    report(`${name}: ${what}, resumed after ${at.toISOString()}`);
    if (!(await waitOrStop(wait))) return { result: 'stopped', summary: `stopped while waiting for the ${what}; session ${id} left open` };
    id = resumeSession(id, name, rel, s);
    idleSince = Date.now();
    return null;
  };
  for (;;) {
    await sleep(POLL_MS);
    if (existsSync(marker)) {
      const m = readJson(marker);
      if (!m && ++badReads < 3) continue; // maybe still being written: read it again
      const bad = !m ? 'is not JSON'
        : m.step !== kind || (card && m.card !== card) ? `is for ${m.card ?? '-'} ${m.step ?? '-'}, not ${card ?? '-'} ${kind}`
          : !RESULTS.includes(m.result) ? `has an unknown result "${m.result}"` : null;
      if (bad) { closeSession(id); return { result: 'failed', summary: `${relMarker} ${bad}` }; }
      if (m.result !== 'limit') { closeSession(id); return m; }
      const at = new Date(m.resetAt);
      rmSync(marker, { force: true });
      const r = await waitLimit(Number.isNaN(at.getTime()) ? new Date(Date.now() + 60 * 60000) : at, `limit (${m.summary ?? 'no summary'})`);
      if (r) return r;
      continue;
    }
    const list = agents();
    if (!list) continue;
    const a = list.find((x) => x.id === id);
    if (!a) {
      STATE.open = (STATE.open ?? []).filter((o) => o.id !== id);
      return { result: 'failed', summary: `session ${id} disappeared without a marker` };
    }
    if (a.state === 'working') { idleSince = Date.now(); lastWait = null; continue; }
    if (existsSync(F.stop) && ['stopped', 'failed'].includes(a.state)) {
      closeSession(id);
      return { result: 'stopped', summary: `session ${id} was stopped after the supervisor asked the run to stop` };
    }
    if (a.waitingFor && a.waitingFor !== lastWait) log(`${name}: waits on the supervisor (${a.waitingFor})`);
    lastWait = a.waitingFor ?? lastWait;
    // A limit counts only when it is new: a limit already waited out stays in the output after a resume.
    const out = stripAnsi(claudeRun(['logs', id], 60000).out).trimEnd().split('\n');
    const limits = out.filter((l) => LIMIT.test(l)).length;
    const fresh = limits > limitsSeen && out.slice(-12).some((l) => LIMIT.test(l));
    limitsSeen = limits;
    if (fresh) {
      const r = await waitLimit(limitIn(out.slice(-12).join('\n')), 'usage limit');
      if (r) return r;
      continue;
    }
    if (a.state === 'failed') {
      if (respawned) return { result: 'failed', summary: `session ${id} failed twice without a marker; left for the supervisor` };
      log(`${name}: session failed; respawning once`);
      claudeRun(['respawn', id], 60000);
      respawned = true;
      continue;
    }
    if (Date.now() - idleSince > waitMs) return { result: 'waiting', summary: `no answer for ${s.waitHours} h; session ${id} left open` };
    // blocked, done or stopped with no marker: the session waits on the supervisor (a question, a plain-text
    // reply, or idle-stopped after about an hour; a reply from the phone resumes it). Keep waiting.
  }
}

/** Resumes a session after a limit, keeping its id: stop + rm, then --resume <sessionId>. */
function resumeSession(id, name, rel, s) {
  const sessionId = STATE.step?.sessionId ?? agents()?.find((x) => x.id === id)?.sessionId;
  if (!sessionId) throw new Error(`cannot resume session ${id}: its session id is unknown (left open)`);
  STATE.step = { ...STATE.step, sessionId };
  save();
  closeSession(id);
  const nid = startSession(name, `The limit has reset. Continue from where you stopped; the instructions are in ${rel}`, s, sessionId);
  STATE.step = { ...STATE.step, id: nid, resumedAt: now() };
  save();
  log(`${name}: resumed as ${nid}`);
  return nid;
}

/** Sleeps up to ms; false when a stop was asked meanwhile. */
async function waitOrStop(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (existsSync(F.stop)) return false;
    await sleep(Math.min(POLL_MS, end - Date.now()));
  }
  return true;
}

/** Changed files in the tree, the run's own folder left out. */
const dirty = () => git('status', '--porcelain').stdout.split('\n').filter((l) => l.trim() && !/\.project\/autopilot\//.test(l));

// ─── The run ────────────────────────────────────────────────────────────────

async function run() {
  STATE = readJson(F.state);
  if (!STATE) throw new Error('no state.json: start the run with "start"');
  // Only the run "start" created may go on: the lock names it.
  if (!STATE.runId || readJson(F.lock)?.runId !== STATE.runId) { console.error('This run does not hold the lock: start it with "start".'); process.exit(2); }
  STATE.pid = process.pid;
  STATE.status = 'running';
  save();
  writeFileSync(F.lock, JSON.stringify({ runId: STATE.runId, pid: process.pid }));
  const s = STATE.settings;
  const lines = [];
  let reason = 'every approved card is done';
  let started = false;
  let last = null;
  try {
    for (const id of STATE.cards) {
      if (existsSync(F.stop)) { reason = 'stopped by the supervisor'; break; }
      const b = board();
      const c = b?.cards.find((x) => x.id === id);
      if (!c) { reason = `card ${id} is not on the board`; break; }
      if (c.status !== 'todo') { reason = `card ${id} is ${c.status}, not todo`; break; }
      if (!c.ready) { reason = `card ${id} waits on ${c.waitingOn.join(', ')}`; break; }
      started = true;
      const r1 = await step('card', id, cardPrompt(c), s);
      last = r1.result;
      report(`${id} card: ${r1.result}${r1.summary ? ` (${r1.summary})` : ''}`);
      if (r1.result !== 'ok') { reason = `${id}: card step ${r1.result}${r1.summary ? `: ${r1.summary}` : ''}`; lines.push(`${id}: card step ${r1.result}`); break; }
      // The marker is the session's word; the branch, its commit, a clean tree and the card's committed status are checked here.
      const br = git('branch', '--list', `${id}-*`, '--format=%(refname:short)').stdout.trim().split('\n').filter(Boolean);
      const commits = br.length === 1 ? git('log', '--oneline', `main..${br[0]}`, `--grep=^${id}:`).stdout.trim() : '';
      const here = git('branch', '--show-current').stdout.trim();
      const st = board()?.cards.find((x) => x.id === id)?.status;
      const notOk = br.length !== 1 ? `${br.length} branches match ${id}-*`
        : !commits ? `branch ${br[0]} has no commit starting with "${id}:"`
          : here !== br[0] ? `the tree is on ${here || '?'}, not ${br[0]}`
            : dirty().length ? `${dirty().length} file(s) are not committed`
              : st !== 'review' ? `the card is ${st ?? '?'} on ${br[0]}` : null;
      if (notOk) { reason = `${id}: the card step said ok, but ${notOk}`; lines.push(`${id}: card step not confirmed`); last = 'unconfirmed'; break; }
      log(`${id}: card step ok on ${br[0]}`);
      if (existsSync(F.stop)) { reason = 'stopped by the supervisor'; lines.push(`${id}: in review, not merged`); break; }
      const r2 = await step('review', id, reviewPrompt(c, s), s);
      last = r2.result;
      report(`${id} review: ${r2.result}${r2.summary ? ` (${r2.summary})` : ''}`);
      if (r2.result !== 'ok') { reason = `${id}: review step ${r2.result}${r2.summary ? `: ${r2.summary}` : ''}`; lines.push(`${id}: in review (${r2.result})`); break; }
      const branch = git('branch', '--show-current').stdout.trim();
      const done = board()?.cards.find((x) => x.id === id)?.status;
      const changed = dirty().length;
      if (branch !== 'main' || changed || done !== 'done') {
        reason = `${id}: the review step said merged, but ${branch !== 'main' ? `the tree is on ${branch || '?'}` : changed ? `${changed} file(s) on main are not committed` : `main shows ${done ?? '?'}`}`;
        lines.push(`${id}: merge not confirmed`);
        last = 'unconfirmed';
        break;
      }
      lines.push(`${id}: merged (${r2.summary ?? ''})`);
      STATE.done = [...(STATE.done ?? []), id];
      save();
    }
    // No hand-off while a session is still open (waiting on the supervisor or a limit) or the tree is in doubt.
    if (started && !['waiting', 'limit', 'stopped', 'unconfirmed'].includes(last) && !(STATE.open ?? []).length) {
      const r = await step('handoff', null, handoffPrompt(lines, reason), s);
      report(`handoff: ${r.result}${r.summary ? ` (${r.summary})` : ''}`);
      if (r.result !== 'ok') reason += `; the hand-off step ${r.result}${r.summary ? `: ${r.summary}` : ''} (NEXT.md may be out of date)`;
    } else if (started) reason += '; no hand-off (a session is still open or the tree needs a look)';
    STATE.status = 'finished';
  } catch (e) {
    reason = `error: ${e.message}`;
    STATE.status = 'failed';
    log(reason);
  }
  STATE.reason = reason;
  STATE.endedAt = now();
  STATE.step = null;
  save();
  rmSync(F.lock, { force: true });
  report(`run ended: ${reason}`);
  log(`run ended: ${reason}`);
}

// ─── Commands ───────────────────────────────────────────────────────────────

function printPlan(p) {
  if (flag('--json')) { console.log(JSON.stringify(p, null, 2)); return; }
  for (const n of p.notes) console.log(`note: ${n}`);
  if (p.cards.length) {
    console.log('Cards the run would take, in order:');
    for (const c of p.cards) console.log(`  ${c.id}  ${c.title}  (${c.size}, ${c.priority})${c.ready ? '' : `  after ${c.waitingOn.join(', ')}`}`);
  }
  if (p.skipped?.length) console.log(`Skipped:\n${p.skipped.map((x) => `  ${x}`).join('\n')}`);
  if (p.problems.length) console.log(`Cannot start:\n${p.problems.map((x) => `  - ${x}`).join('\n')}`);
  else console.log(`Ready. Settings: ${JSON.stringify(p.settings)}`);
}

const listOpt = (name) => opt(name)?.split(',').map((x) => x.trim()).filter(Boolean) ?? null;
const maxOpt = () => { const m = opt('--max'); return m && /^\d+$/.test(m) ? Number(m) : null; };

async function main() {
  if (cmd === 'plan') {
    const p = plan({ max: maxOpt(), cards: listOpt('--cards') });
    printPlan(p);
    process.exit(p.problems.length ? 1 : 0);
  }
  if (!ROOT) { console.error('Not inside a devflow project (no .project/config.json found).'); process.exit(2); }
  mkdirSync(DIR, { recursive: true });
  if (cmd === 'start') {
    const cards = listOpt('--cards');
    if (!cards) { console.error('start needs --cards A,B (the list the supervisor approved, from "plan").'); process.exit(2); }
    const p = plan({ cards, max: cards.length });
    const ids = p.cards.map((c) => c.id);
    if (p.problems.length || ids.join() !== cards.join()) {
      printPlan(p);
      if (!p.problems.length) console.log(`The approved list (${cards.join(', ')}) is not what the board gives now (${ids.join(', ') || 'none'}): run plan again.`);
      process.exit(1);
    }
    const s = { ...p.settings, ...(opt('--model') ? { model: opt('--model') } : {}) };
    if (s.model && !/^[\w.\-[\]]+$/.test(s.model)) { console.error('Bad --model.'); process.exit(2); }
    const runId = `${Date.now().toString(36)}-${process.pid}`;
    if (!takeLock(runId)) { console.log(`A run is already going (${relative(ROOT, F.lock)}): /devflow:autopilot status.`); process.exit(1); }
    ignoreRunFolder();
    writeRunSettings(s);
    rmSync(F.stop, { force: true });
    for (const c of cards) for (const k of ['card', 'review']) rmSync(join(DIR, `${c}.${k}.json`), { force: true });
    rmSync(join(DIR, 'handoff.json'), { force: true });
    STATE = { runId, status: 'starting', startedAt: now(), cards, settings: s, done: [], step: null, open: [] };
    save();
    appendFileSync(F.report, `\n## Run ${now()}: ${cards.join(', ')}\n\n`);
    const out = openSync(F.log, 'a');
    const child = spawn(process.execPath, [SELF, 'run', '--project', ROOT], { cwd: ROOT, detached: true, stdio: ['ignore', out, out], windowsHide: true });
    child.unref();
    STATE.pid = child.pid;
    save();
    writeFileSync(F.lock, JSON.stringify({ runId, pid: child.pid }));
    console.log(`Autopilot started (pid ${child.pid}) for ${cards.join(', ')}. Log: ${relative(ROOT, F.log)}; report: ${relative(ROOT, F.report)}.`);
    return;
  }
  if (cmd === 'run') return run();
  if (cmd === 'stop') {
    writeFileSync(F.stop, now());
    console.log('Stop asked: the run finishes the current step, then hands off and stops.');
    return;
  }
  if (cmd === 'status') {
    const st = readJson(F.state);
    const running = st?.status === 'running' && alive(st.pid);
    const info = st ? { ...st, alive: running, stopAsked: existsSync(F.stop) } : { status: 'none' };
    if (flag('--json')) { console.log(JSON.stringify(info, null, 2)); return; }
    if (!st) { console.log('No autopilot run in this project.'); return; }
    console.log(`Run ${st.status}${st.status === 'running' && !running ? ' (but its process is gone)' : ''}, started ${st.startedAt}; cards ${st.cards.join(', ')}; done ${(st.done ?? []).join(', ') || 'none'}.`);
    if (st.step) console.log(`Now: ${st.step.name} (session ${st.step.id}, since ${st.step.startedAt}).`);
    if (st.reason) console.log(`Ended: ${st.reason}`);
    if (info.stopAsked && running) console.log('Stop asked: it stops after the current step.');
    return;
  }
  console.error('Usage: autopilot.mjs plan|start|status|stop [--project <dir>] [--cards A,B] [--max N] [--model <m>] [--json]');
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) await main();
