// Autopilot checks: a fake `claude` on PATH plays the background sessions (it does the card and review
// steps with git and writes the markers), and the runner is driven through plan / start / status / stop
// on scaffolds in the temp folder.
//   node tests/autopilot.test.mjs        exit 1 if any check fails
import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'devflow');
const AP = join(KIT, 'scripts', 'autopilot.mjs');
const SCR = join(tmpdir(), 'devflow-tests', 'autopilot');
rmSync(SCR, { recursive: true, force: true });
mkdirSync(SCR, { recursive: true });
let fails = 0;
const ok = (cond, name) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) fails++; };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

// ── The fake claude ─────────────────────────────────────────────────────────
// Sessions live in <project>/.fake-claude.json (kept out of Git by .git/info/exclude). What a step does
// comes from <project>/.fake-scenario.json: { "<ID>.<step>": "ok" | "declined" | "failed" | "limit" | "ask" | "vanish" | "nocommit" | "nomerge" | "logs-limit" | "wrongstep" }.
const FAKE = join(SCR, 'bin');
mkdirSync(FAKE, { recursive: true });
writeFileSync(join(FAKE, 'fake-claude.mjs'), String.raw`
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
const a = process.argv.slice(2);
const cwd = process.cwd();
const SF = join(cwd, '.fake-claude.json');
const st = existsSync(SF) ? JSON.parse(readFileSync(SF, 'utf8')) : { n: 0, sessions: [] };
const save = () => writeFileSync(SF, JSON.stringify(st, null, 2));
appendFileSync(join(cwd, '.fake-calls.log'), JSON.stringify(a) + '\n');
const git = (...x) => execFileSync('git', x, { cwd, encoding: 'utf8' });
const scen = existsSync(join(cwd, '.fake-scenario.json')) ? JSON.parse(readFileSync(join(cwd, '.fake-scenario.json'), 'utf8')) : {};
const setStatus = (id, from, to) => {
  const f = join(cwd, 'docs/board/cards/91-wrk.md');
  const re = new RegExp('(## ' + id + ' [\\s\\S]*?> status: )' + from);
  writeFileSync(f, readFileSync(f, 'utf8').replace(re, '$1' + to));
};
const mark = (file, o) => writeFileSync(join(cwd, '.project/autopilot', file), JSON.stringify(o));
if (a[0] === '--version') { console.log((process.env.FAKE_CLAUDE_VERSION || '2.1.400') + ' (Claude Code)'); process.exit(0); }
if (a[0] === 'agents') { console.log(JSON.stringify(st.sessions)); process.exit(0); }
if (a[0] === 'logs') { const s = st.sessions.find((x) => x.id === a[1]); console.log(s?.logs ?? ''); process.exit(0); }
if (['stop', 'rm', 'respawn'].includes(a[0])) {
  const s = st.sessions.find((x) => x.id === a[1]);
  if (a[0] === 'rm') st.sessions = st.sessions.filter((x) => x.id !== a[1]);
  else if (s) s.state = a[0] === 'stop' ? 'stopped' : 'working';
  save(); process.exit(0);
}
// The steps' work: git and the marker, as a real session would do it.
function act(card, kind, what) {
  const key = card ? card + '.' + kind : kind;
  if (what === 'wrongstep') mark(key + '.json', { card, step: 'review', result: 'ok', summary: 'marker for another step' });
  else if (['declined', 'failed', 'needs-supervisor'].includes(what)) mark(key + '.json', { card, step: kind, result: what, summary: 'fake ' + what });
  else if (kind === 'card') {
    git('switch', '-q', '-c', card + '-fake');
    if (what !== 'nocommit') {
      setStatus(card, 'todo', 'review');
      git('commit', '-qam', card + ': fake work');
    }
    mark(key + '.json', { card, step: 'card', result: 'ok', summary: 'fake card' });
  } else if (kind === 'review') {
    const br = card + '-fake';
    git('switch', '-q', br);
    setStatus(card, 'review', 'done');
    git('commit', '-qam', card + ': approved');
    git('switch', '-q', 'main');
    if (what !== 'nomerge') git('merge', '-q', '--no-ff', '-m', 'Merge ' + br, br);
    mark(key + '.json', { card, step: 'review', result: 'ok', summary: 'fake merge' });
  } else mark('handoff.json', { step: 'handoff', result: 'ok', summary: 'fake handoff' });
}
// Test-only: the supervisor answers a waiting session from the phone, and it finishes its step.
if (a[0] === '_answer') {
  const s = st.sessions.find((x) => x.id === a[1]);
  if (!s) { console.error('fake claude: no session ' + a[1]); process.exit(2); }
  Object.assign(s, { state: 'done', status: 'done', waitingFor: null });
  act(s.card, s.kind, 'ok');
  save(); process.exit(0);
}
if (!a.includes('--bg')) { console.error('fake claude: unknown call'); process.exit(2); }
if (process.env.FAKE_CLAUDE_UNTRUSTED) { console.log('Workspace not trusted. Run claude here first.'); process.exit(1); }
const name = a[a.indexOf('-n') + 1];
const resume = a.includes('--resume') ? a[a.indexOf('--resume') + 1] : null;
const prompt = a[a.length - 1];
const m = prompt.match(/autopilot\/(?:([A-Z]+-\d+)\.)?(card|review|handoff)\.prompt\.md/);
const [, card, kind] = m;
const key = card ? card + '.' + kind : kind;
let what = scen[key] ?? 'ok';
if (what === 'limit' && resume) what = 'ok';
const id = resume ? st.sessions.find((x) => x.sessionId === resume)?.id ?? 'gone' : 'f' + (++st.n);
const sess = { id, sessionId: resume ?? 'sess-' + id, name, state: 'done', status: 'done', waitingFor: null, cwd, logs: '', card, kind };
st.sessions = st.sessions.filter((x) => x.id !== id);
st.sessions.push(sess);
if (what === 'ask') { sess.state = 'blocked'; sess.status = 'waiting'; sess.waitingFor = 'input needed'; }
else if (what === 'vanish') st.sessions.pop();
else if (what === 'logs-limit') { sess.state = 'blocked'; sess.logs = "working...\nYou've hit your session limit · resets 3:45pm"; }
else if (what === 'limit') mark(key + '.json', { card, step: kind, result: 'limit', resetAt: new Date(Date.now() + 500).toISOString(), summary: 'session limit' });
else act(card, kind, what);
save();
console.log('backgrounded · ' + id + ' · ' + name);
`);
writeFileSync(join(FAKE, 'claude.cmd'), `@node "%~dp0fake-claude.mjs" %*\r\n`);
writeFileSync(join(FAKE, 'claude'), `#!/bin/sh\nexec node "$(dirname "$0")/fake-claude.mjs" "$@"\n`, { mode: 0o755 });

const home = join(SCR, 'home');
mkdirSync(join(home, '.claude'), { recursive: true });
const ENV = { ...process.env, HOME: home, USERPROFILE: home, DEVFLOW_AUTOPILOT_POLL_MS: '150', DEVFLOW_AUTOPILOT_MARGIN_MS: '0' };
for (const k of Object.keys(ENV)) if (/^path$/i.test(k)) delete ENV[k];
ENV.PATH = [FAKE, dirname(process.execPath), ...(process.env.PATH ?? process.env.Path ?? '').split(process.platform === 'win32' ? ';' : ':')].join(process.platform === 'win32' ? ';' : ':');

// ── A project with three small cards: WRK-02 depends on WRK-01 ─────────────
const CARDS = `---
id: WRK
title: Work
order: 91
---

## WRK-01 · First
> status: todo | priority: P0 | layer: core | size: S | phase: 0

#### Log

## WRK-02 · Second, after the first
> status: todo | priority: P0 | layer: core | size: M | phase: 0 | depends: WRK-01

#### Log

## WRK-03 · Too big for the autopilot
> status: todo | priority: P0 | layer: core | size: L | phase: 0

#### Log
`;
function project(name, { config, scenario } = {}) {
  const dir = join(SCR, name);
  execFileSync('node', [join(KIT, 'scripts/scaffold.mjs'), '--target', dir, '--name', 'Auto Test', '--summary', 'S', '--lang', 'en', '--preset', 'none', '--no-git'], { stdio: 'pipe', env: ENV });
  writeFileSync(join(dir, 'docs/board/cards/91-wrk.md'), CARDS);
  if (config) {
    const f = join(dir, '.project/config.json');
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), ...config }, null, 2));
  }
  if (scenario) writeFileSync(join(dir, '.fake-scenario.json'), JSON.stringify(scenario));
  const g = (...x) => execFileSync('git', x, { cwd: dir, stdio: 'pipe' });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@example.com'); g('config', 'user.name', 'T'); g('config', 'core.autocrlf', 'false');
  writeFileSync(join(dir, '.git/info/exclude'), '.fake-*\n');
  g('add', '-A'); g('commit', '-qm', 'init');
  return dir;
}
const ap = (dir, ...a) => spawnSync(process.execPath, [AP, ...a], { cwd: dir, encoding: 'utf8', env: ENV });
const status = (dir) => readJson(join(dir, '.project/autopilot/state.json'));
async function finish(dir, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = status(dir);
    if (s && ['finished', 'failed'].includes(s.status)) return s;
    await new Promise((r) => setTimeout(r, 200));
  }
  return status(dir);
}
const cardStatus = (dir, id) => readFileSync(join(dir, 'docs/board/cards/91-wrk.md'), 'utf8').match(new RegExp(`## ${id} [\\s\\S]*?> status: (\\w[\\w-]*)`))[1];
const calls = (dir) => readFileSync(join(dir, '.fake-calls.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

// ── Unit: limit text, settings ──────────────────────────────────────────────
const m = await import(pathToFileURL(AP).href);
const from = new Date(2026, 11, 5, 14, 0, 0);
const t1 = m.limitIn("You've hit your session limit · resets 3:45pm", from);
const t2 = m.limitIn("You've hit your session limit · resets 9am", from);
ok(t1.getHours() === 15 && t1.getMinutes() === 45 && t1.getDate() === 5, 'limitIn: "resets 3:45pm" is today 15:45');
ok(t2.getHours() === 9 && t2.getDate() === 6, 'limitIn: a reset time already past is tomorrow');
ok(m.limitIn('all good', from) === null, 'limitIn: no limit text, no time');
const fromU = new Date(Date.UTC(2026, 11, 5, 12, 0, 0));
ok(m.limitIn("You've hit your session limit · resets 3:45pm (UTC)", fromU)?.getTime() === Date.UTC(2026, 11, 5, 15, 45), 'limitIn: a zone after the time is used, not the local zone');
ok(m.limitIn("You've hit your session limit · resets 15:45 (Africa/Cairo)", fromU)?.getTime() === Date.UTC(2026, 11, 5, 13, 45), 'limitIn: a 24-hour time in a named zone');
const notes = [];
const s1 = m.settingsOf({ autopilot: { maxCards: 0, sizes: ['XS'], push: 'always', model: 'opus' } }, notes);
ok(s1.maxCards === 3 && s1.sizes.join() === 'S,M' && s1.push === 'ask' && s1.model === 'opus' && notes.length === 3, 'settingsOf: bad values fall back to the defaults with a note each; a good model is kept');
ok(/Never commit on main/.test(m.cardPrompt({ id: 'WRK-01', title: 'T' })) && /WRK-01\.card\.json/.test(m.cardPrompt({ id: 'WRK-01', title: 'T' })), 'card prompt: names its marker and forbids commits on main');
ok(/only after asking the supervisor/.test(m.reviewPrompt({ id: 'WRK-01', title: 'T' }, { push: 'ask' })) && /never during the run/.test(m.reviewPrompt({ id: 'WRK-01', title: 'T' }, { push: 'never' })), 'review prompt: push asks the phone, or never with push "never"');

// ── plan: preflight and the cards ───────────────────────────────────────────
const p1 = project('ap-plan');
const pl = ap(p1, 'plan', '--json');
const plj = JSON.parse(pl.stdout);
ok(pl.status === 0 && plj.cards.map((c) => c.id).includes('WRK-01') && !plj.cards.some((c) => c.id === 'WRK-03') && plj.skipped.some((x) => /WRK-03: size L/.test(x)), `plan: takes S/M todo cards, skips size L (${pl.stdout.slice(0, 300)})`);
const pl2 = JSON.parse(ap(p1, 'plan', '--json', '--cards', 'WRK-01,WRK-02').stdout);
ok(pl2.cards.map((c) => c.id).join() === 'WRK-01,WRK-02' && pl2.problems.length === 0, 'plan --cards: the listed cards in board order; WRK-02 may follow WRK-01 in the same run');
const pl3 = JSON.parse(ap(p1, 'plan', '--json', '--cards', 'WRK-02').stdout);
ok(pl3.cards.length === 0 && pl3.skipped.some((x) => /WRK-02: waits on WRK-01, which this run does not take/.test(x)) && pl3.problems.some((x) => /no card/.test(x)), `plan: a card whose dependency is neither merged nor earlier in the run is skipped (${JSON.stringify(pl3.skipped)})`);
writeFileSync(join(p1, 'stray.txt'), 'x');
ok(JSON.parse(ap(p1, 'plan', '--json').stdout).problems.some((x) => /not clean/.test(x)), 'plan: a dirty tree blocks the run');
rmSync(join(p1, 'stray.txt'));
execFileSync('git', ['switch', '-q', '-c', 'other'], { cwd: p1 });
ok(JSON.parse(ap(p1, 'plan', '--json').stdout).problems.some((x) => /not main/.test(x)), 'plan: a branch other than main blocks the run');
execFileSync('git', ['switch', '-q', 'main'], { cwd: p1 });
const old = spawnSync(process.execPath, [AP, 'plan', '--json'], { cwd: p1, encoding: 'utf8', env: { ...ENV, FAKE_CLAUDE_VERSION: '2.1.100' } });
ok(JSON.parse(old.stdout).problems.some((x) => /older than/.test(x)), 'plan: an older Claude Code blocks the run');
const st0 = ap(p1, 'start');
ok(st0.status === 2 && /needs --cards/.test(st0.stderr), 'start: needs the approved list');
const st1 = ap(p1, 'start', '--cards', 'WRK-02,WRK-01');
ok(st1.status === 1 && /not what the board gives/.test(st1.stdout), 'start: a list that differs from the board order is refused');

// ── A full run: two cards, both merged, then the hand-off ───────────────────
const p2 = project('ap-run');
const r2 = ap(p2, 'start', '--cards', 'WRK-01,WRK-02');
ok(r2.status === 0 && /Autopilot started/.test(r2.stdout), `start: the run starts in the background (${r2.stdout}${r2.stderr})`);
const f2 = await finish(p2);
ok(f2?.status === 'finished' && f2.done.join() === 'WRK-01,WRK-02' && /every approved card is done/.test(f2.reason), `run: both cards merged (${JSON.stringify(f2)})`);
ok(cardStatus(p2, 'WRK-01') === 'done' && cardStatus(p2, 'WRK-02') === 'done' && execFileSync('git', ['branch', '--show-current'], { cwd: p2, encoding: 'utf8' }).trim() === 'main', 'run: main shows both cards done');
const c2 = calls(p2).filter((c) => c.includes('--bg'));
ok(c2.length === 5 && c2.every((c) => c.includes('--remote-control') && c.includes('--settings')), `run: five sessions (2 cards x card+review, hand-off), each with Remote Control and the run settings (${c2.length})`);
ok(c2.map((c) => c[c.indexOf('-n') + 1]).join('|') === 'Auto-Test WRK-01 card|Auto-Test WRK-01 review|Auto-Test WRK-02 card|Auto-Test WRK-02 review|Auto-Test handoff', 'run: session names say the project, the card and the step');
const rs = readJson(join(p2, '.project/autopilot/settings.json'));
ok(rs.worktree.bgIsolation === 'none' && rs.permissions.ask.includes('Bash(git push*)') && !rs.permissions.allow.some((x) => /push/.test(x)), 'run settings: no worktree, git push asks (never allowed)');
ok(execFileSync('git', ['check-ignore', '-q', '.project/autopilot/state.json'], { cwd: p2 }) !== null && execFileSync('git', ['status', '--porcelain'], { cwd: p2, encoding: 'utf8' }).trim() === '', 'run: .project/autopilot/ is ignored and the tree stays clean');
ok(readFileSync(join(p2, '.project/autopilot/report.md'), 'utf8').includes('WRK-02 review: ok'), 'run: the report lists every step');
const fk = readJson(join(p2, '.fake-claude.json'));
ok(fk.sessions.length === 0, 'run: every finished session is stopped and removed');
ok(/Run finished/.test(ap(p2, 'status').stdout), 'status: says the run finished');

// ── Merge declined: the run stops, the card waits in review, hand-off still runs ──
const p3 = project('ap-declined', { scenario: { 'WRK-01.review': 'declined' } });
ap(p3, 'start', '--cards', 'WRK-01,WRK-02');
const f3 = await finish(p3);
ok(f3?.status === 'finished' && f3.done.length === 0 && /WRK-01: review step declined/.test(f3.reason) && existsSync(join(p3, '.project/autopilot/handoff.json')), `declined: the run stops after WRK-01, then hands off (${f3?.reason})`);
ok(!calls(p3).some((c) => c.includes('--bg') && c.at(-1).includes('WRK-02')), 'declined: WRK-02 is never started');

// ── Card step failed ────────────────────────────────────────────────────────
const p4 = project('ap-failed', { scenario: { 'WRK-01.card': 'failed' } });
ap(p4, 'start', '--cards', 'WRK-01');
const f4 = await finish(p4);
ok(/WRK-01: card step failed: fake failed/.test(f4?.reason ?? ''), `failed: the reason is reported (${f4?.reason})`);

// ── A marker "ok" without the commit is not trusted ─────────────────────────
const p5 = project('ap-nocommit', { scenario: { 'WRK-01.card': 'nocommit' } });
ap(p5, 'start', '--cards', 'WRK-01');
const f5 = await finish(p5);
ok(/no commit starting with "WRK-01:"/.test(f5?.reason ?? ''), `nocommit: the runner checks the branch, not only the marker (${f5?.reason})`);

// ── Usage limit in the marker: wait, resume the same session, go on ─────────
const p6 = project('ap-limit', { scenario: { 'WRK-01.card': 'limit' } });
ap(p6, 'start', '--cards', 'WRK-01');
const f6 = await finish(p6);
const res6 = calls(p6).filter((c) => c.includes('--resume'));
ok(f6?.status === 'finished' && f6.done.join() === 'WRK-01' && res6.length === 1 && res6[0][res6[0].indexOf('--resume') + 1] === 'sess-f1', `limit: resumed by session id after the reset, then merged (${f6?.reason})`);

// ── A session gone without a marker ─────────────────────────────────────────
const p7 = project('ap-vanish', { scenario: { 'WRK-01.card': 'vanish' } });
ap(p7, 'start', '--cards', 'WRK-01');
const f7 = await finish(p7);
ok(/disappeared without a marker/.test(f7?.reason ?? ''), `vanish: the run stops and says why (${f7?.reason})`);

// ── Waiting on the supervisor past autopilot.waitHours: left open, no hand-off ──
const p8 = project('ap-wait', { scenario: { 'WRK-01.card': 'ask' }, config: { autopilot: { waitHours: 0.0005 } } });
ap(p8, 'start', '--cards', 'WRK-01');
const f8 = await finish(p8);
ok(/card step waiting: no answer for/.test(f8?.reason ?? '') && f8.open?.length === 1 && readJson(join(p8, '.fake-claude.json')).sessions.some((x) => x.state === 'blocked'), `wait: the question stays open for the supervisor (${f8?.reason})`);

// ── stop: finishes the current step, then hands off ─────────────────────────
const p9 = project('ap-stop', { scenario: { 'WRK-01.card': 'ask' } });
ap(p9, 'start', '--cards', 'WRK-01,WRK-02');
let id9 = null;
for (let end = Date.now() + 30000; !id9 && Date.now() < end; await new Promise((r) => setTimeout(r, 100))) id9 = status(p9)?.step?.id ?? null;
ok(/Stop asked/.test(ap(p9, 'stop').stdout), 'stop: asked');
// The supervisor answers from the phone: the same session finishes the card.
execFileSync(process.execPath, [join(FAKE, 'fake-claude.mjs'), '_answer', id9], { cwd: p9, env: ENV });
const f9 = await finish(p9);
ok(f9?.status === 'finished' && /stopped by the supervisor/.test(f9.reason) && cardStatus(p9, 'WRK-01') !== 'done' && !calls(p9).some((c) => c.includes('--bg') && /WRK-01\.review/.test(c.at(-1))), `stop: the run ends after the card step, before its review (${f9?.reason})`);
ok(f9?.open?.length === 0 && readJson(join(p9, '.fake-claude.json')).sessions.length === 0, 'stop: no session is left open');

// ── stop + claude stop: the current step ends at once ──────────────────────
const p9b = project('ap-stop-now', { scenario: { 'WRK-01.card': 'ask' } });
ap(p9b, 'start', '--cards', 'WRK-01');
let id9b = null;
for (let end = Date.now() + 30000; !id9b && Date.now() < end; await new Promise((r) => setTimeout(r, 100))) id9b = status(p9b)?.step?.id ?? null;
ap(p9b, 'stop');
execFileSync(process.execPath, [join(FAKE, 'fake-claude.mjs'), 'stop', id9b], { cwd: p9b, env: ENV });
const f9b = await finish(p9b);
ok(f9b?.status === 'finished' && /stopped/.test(f9b.reason) && f9b.open?.length === 0, `stop now: /devflow:autopilot stop, then claude stop <id>, ends the step (${f9b?.reason})`);

// ── A marker written for another step is not trusted ───────────────────────
const p11 = project('ap-wrongstep', { scenario: { 'WRK-01.card': 'wrongstep' } });
ap(p11, 'start', '--cards', 'WRK-01');
const f11 = await finish(p11);
ok(/is for WRK-01 review, not WRK-01 card/.test(f11?.reason ?? ''), `marker: one for another step fails the step (${f11?.reason})`);

// ── One run per project: the lock, and sessions left open by the last run ──
const p12 = project('ap-lock');
const lockF = join(p12, '.project/autopilot/lock');
mkdirSync(dirname(lockF), { recursive: true });
writeFileSync(lockF, JSON.stringify({ runId: 'other', pid: process.pid }));
const l1 = ap(p12, 'start', '--cards', 'WRK-01');
ok(l1.status === 1 && /already going/.test(l1.stdout), `lock: a live lock refuses a second start (${l1.stdout})`);
writeFileSync(join(p12, '.project/autopilot/state.json'), JSON.stringify({ runId: 'mine', status: 'starting', cards: ['WRK-01'], done: [], open: [] }));
const l2 = ap(p12, 'run');
ok(l2.status === 2, `lock: run refuses a state whose run id is not the lock's (${l2.status} ${l2.stdout}${l2.stderr})`);
writeFileSync(lockF, JSON.stringify({ runId: 'old', pid: 999999 }));
writeFileSync(join(p12, '.fake-claude.json'), JSON.stringify({ n: 50, sessions: [{ id: 'f50', sessionId: 'sess-f50', name: 'old', state: 'blocked', status: 'waiting' }] }));
writeFileSync(join(p12, '.project/autopilot/state.json'), JSON.stringify({ status: 'finished', cards: ['WRK-01'], done: [], open: [{ id: 'f50', name: 'Auto-Test WRK-01 card' }] }));
ok(JSON.parse(ap(p12, 'plan', '--json').stdout).problems.some((x) => /left open by the last run.*f50/.test(x)), 'plan: a session the last run left open blocks a new run');
writeFileSync(join(p12, '.fake-claude.json'), JSON.stringify({ n: 50, sessions: [] }));
const l3 = ap(p12, 'start', '--cards', 'WRK-01');
const f12 = await finish(p12);
ok(l3.status === 0 && f12?.status === 'finished' && f12.done.join() === 'WRK-01' && !existsSync(lockF), `lock: a stale lock is replaced, and the lock goes when the run ends (${l3.stdout}${f12?.reason})`);

// ── Untrusted folder ────────────────────────────────────────────────────────
const p10 = project('ap-untrusted');
spawnSync(process.execPath, [AP, 'start', '--cards', 'WRK-01'], { cwd: p10, encoding: 'utf8', env: { ...ENV, FAKE_CLAUDE_UNTRUSTED: '1' } });
const f10 = await finish(p10);
ok(f10?.status === 'failed' && /not trusted/.test(f10.reason), `untrusted: the run fails with the fix (${f10?.reason})`);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
