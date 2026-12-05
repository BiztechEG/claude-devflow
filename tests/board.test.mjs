// Board and scaffold checks (Codex batch 2, KS2-01..19, and the plugin trials): scaffolds fresh projects in the temp folder,
// plants each finding's case, builds the board and checks the result.
//   node tests/board.test.mjs        exit 1 if any check fails
import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync, writeFileSync, readFileSync, appendFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'devflow');
const SCR = join(tmpdir(), 'devflow-tests');
mkdirSync(SCR, { recursive: true });
// The scaffold reads ~/.claude/devflow.json: every run here gets an empty home, so this machine's defaults
// cannot change a result (KS4-08). homeWith() makes a home holding a given defaults file.
const homeWith = (name, defaults) => {
  const h = join(SCR, name);
  rmSync(h, { recursive: true, force: true });
  mkdirSync(join(h, '.claude'), { recursive: true });
  if (defaults) writeFileSync(join(h, '.claude', 'devflow.json'), JSON.stringify(defaults));
  return { ...process.env, HOME: h, USERPROFILE: h };
};
const ENV = homeWith('home-empty');
let fails = 0;
const ok = (cond, name) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) fails++; };

function scaffold(dir, extra = []) {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  execFileSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', dir, '--name', 'T', '--summary', 'S', '--lang', 'en', '--preset', 'none', '--no-git', ...extra], { stdio: 'pipe', env: ENV });
}
const board = (dir, ...a) => spawnSync('node', [join(dir, 'tools/board/build-board.mjs'), ...a], { cwd: dir, encoding: 'utf8', input: a.includes('--hook') ? a.hookInput : undefined });
const data = (dir) => JSON.parse(readFileSync(join(dir, 'docs/board/board.html'), 'utf8').match(/<script id="board-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);

// ── clean builds first ──
for (const [name, extra] of [['b2-full', ['--modules', 'client,regulated,migration,design-first,offline-deploy']], ['b2-light', []]]) {
  const dir = join(SCR, name);
  scaffold(dir, extra);
  const r = board(dir, '--check');
  ok(r.status === 0, `${name}: clean --check (exit ${r.status}) ${r.status ? r.stdout : ''}`);
}

// ── hostile project (light: no client module) ──
const dir = join(SCR, 'b2-bad');
scaffold(dir, []);
const cards = join(dir, 'docs/board/cards');
writeFileSync(join(cards, '10-bad.md'), `---
id: BAD
title: Bad things
order: 10
---

## BAD-01 · Missing dep, links, fence, log line
> status: todo | priority: P0 | layer: core | size: S | phase: 3 | depends: ZZ-99

[go](../javascript:window.pwned=1) [js](javascript:alert(1)) [ctl](\u0001javascript:alert(2)) [pct](100%.md) [ok](https://example.com)

\`\`\`
## BAD-02 · Example inside a fence
#### Log
\`\`\`

Still the body after the fence.

#### Log
- 2026-11-13 [created]
- 2026-11-13 [constructor] odd type

## BAD-03 · Status from client module
> status: uat | priority: P1 | layer: core | size: S | phase: 3

## BAD-04 · constructor status
> status: constructor | priority: P1 | layer: constructor | size: S | phase: 3

## BAD-05 · diamond top
> status: todo | priority: P3 | layer: core | size: S | phase: 3

## BAD-06 · left
> status: todo | priority: P3 | layer: core | size: S | phase: 3 | depends: BAD-05

## BAD-07 · right
> status: todo | priority: P3 | layer: core | size: S | phase: 3 | depends: BAD-05 | depend: BAD-01

## BAD-08 · bottom
> status: todo | priority: P3 | layer: core | size: S | phase: 3 | depends: BAD-06, BAD-07
`);
writeFileSync(join(cards, '11-x.md'), `---
id: "X\\" onmouseover=\\"alert(1)"
title: injected
---
`);
// duplicate phase
appendFileSync(join(cards, '_phases.md'), `\n## 3 · Build again\n> goal: dup\n`);
// requirements: escaped pipe + duplicate
appendFileSync(join(dir, 'docs/requirements.md'), `\n## REQ · Reqs\n\n| ID | Requirement | Type | Source | Status |\n|---|---|---|---|---|\n| REQ-01 | A \\| B | feature | test | dropped |\n| REQ-01 | dup | feature | test | agreed |\n`);
// ADRs: no status, unknown status, bad Cards line
writeFileSync(join(dir, 'docs/adr/090-no-status.md'), `# ADR-090: No status\n\n- Date: 2026-11-13\n\nBody.\n`);
writeFileSync(join(dir, 'docs/adr/091-odd-status.md'), `# ADR-091: Odd\n\n- Status: maybe\n- Date: 2026-11-13\n- Cards: ZZ-98\n\nBody.\n`);

const r = board(dir);
const out = r.stdout + r.stderr;
const d = data(dir);
const T = new Map(d.tasks.map((t) => [t.id, t]));
const html = readFileSync(join(dir, 'docs/board/board.html'), 'utf8');
const body1 = T.get('BAD-01').html;

ok(!d.sections.some((s) => s.id.includes('"')) && /section id/.test(out), 'KS2-01 bad section id skipped with a warning');
ok(!/href="javascript:/i.test(body1) && !/href="\u0001/.test(body1), 'KS2-02 no javascript: href');
ok(/href="\.\/javascript:/.test(body1), 'KS2-02 ../javascript: path stays relative (./)');
ok(T.get('BAD-01').ready === false && T.get('BAD-01').waitingOn.includes('ZZ-99') && d.next !== 'BAD-01', 'KS2-03 missing dep holds the card');
ok(T.get('BAD-05').unlocks === 3 && T.get('BAD-06').unlocks === 1 && T.get('BAD-07').unlocks === 1, `KS2-04 diamond unlocks (${['BAD-05','BAD-06','BAD-07'].map((i) => T.get(i).unlocks)})`);
ok(!T.has('BAD-02') && /Still the body/.test(body1), 'KS2-05 headings inside a fence ignored');
ok(/href="cards\/100%25\.md"/.test(body1), 'KS2-07 bad %-sequence does not crash the build');
ok(/ID 3 appears more than once/.test(out), 'KS2-11 duplicate phase warned');
ok(/REQ-01 appears more than once/.test(out), 'KS2-12 duplicate requirement warned');
ok(/BAD-04: unknown status "constructor"/.test(out) && /unknown layer "constructor"/.test(out) && T.get('BAD-04').status === 'todo', 'KS2-09 constructor not a valid status/layer');
ok(/BAD-03: status "uat" needs the client module/.test(out) && T.get('BAD-03').status === 'review', 'KS2-14 uat without client module mapped to review');
ok(d.decisions.find((x) => x.id === 'ADR-090').status === 'unknown' && d.decisions.find((x) => x.id === 'ADR-091').status === 'unknown', 'KS2-17 ADR missing/odd status = unknown');
ok(/10-bad\.md:\d+ — BAD-01: unknown log type \[constructor\]/.test(out), 'KS2-19 log warning on the log line');
const logLine = readFileSync(join(cards, '10-bad.md'), 'utf8').split('\n').findIndex((l) => l.includes('[constructor]')) + 1;
ok(out.includes(`10-bad.md:${logLine} — BAD-01: unknown log type`), `KS2-19 exact log line ${logLine}`);
const statusLine = readFileSync(join(dir, 'docs/adr/091-odd-status.md'), 'utf8').split('\n').findIndex((l) => l.startsWith('- Status')) + 1;
ok(out.includes(`091-odd-status.md:${statusLine} — ADR-091: unknown status`), 'KS2-19 ADR status warning on its line');
ok(d.requirements.done <= d.requirements.total, 'KS2-18 done never above total');
ok(/BAD-07: unknown key "depend"/.test(out) && !/BAD-06: unknown key/.test(out), 'trial: unknown meta key warned');
ok(T.get('BAD-03').delivered === true && 'delivered' in T.get('BAD-05'), 'KS2-13 delivered sent to the page');

// KS2-06: escaped pipe keeps columns
writeFileSync(join(dir, 'docs/requirements.md'), readFileSync(join(dir, 'docs/requirements.md'), 'utf8').replace('| REQ-01 | dup | feature | test | agreed |\n', ''));
// KS2-13: gate written explicitly in depends, gate in review
// KS2-08: null config
const cfgPath = join(dir, '.project/config.json');
const cfg = readFileSync(cfgPath, 'utf8');
writeFileSync(cfgPath, 'null');
let r2 = board(dir, '--check');
ok(r2.status !== null && /not a JSON object/.test(r2.stdout), `KS2-08 null config: no crash, warning (exit ${r2.status})`);
writeFileSync(cfgPath, JSON.stringify({ ...JSON.parse(cfg), replyLanguage: 'constructor' }));
r2 = board(dir, '--check');
ok(/unknown replyLanguage "constructor"/.test(r2.stdout), 'KS2-09 replyLanguage constructor falls back to English');
writeFileSync(cfgPath, cfg);

// KS2-16: stop mode
const s = board(dir, '--stop');
ok(s.status === 0 && JSON.parse(s.stdout).systemMessage.includes('warning'), 'KS2-16 --stop reports warnings, exit 0');
const sc = spawnSync('node', [join(SCR, 'b2-light/tools/board/build-board.mjs'), '--stop'], { encoding: 'utf8' });
ok(sc.status === 0 && sc.stdout === '', 'KS2-16 --stop silent when clean');

// KS2-06 / 13 on a full project with client module
const full = join(SCR, 'b2-full');
const req = readFileSync(join(full, 'docs/requirements.md'), 'utf8');
writeFileSync(join(full, 'docs/requirements.md'), req + `\n## PIP · Pipes\n\n| ID | Requirement | Type | Source | Status |\n|---|---|---|---|---|\n| PIP-01 | A \\| B | feature | test | dropped |\n`);
const r3 = board(full);
const d3 = data(full);
ok(!/PIP-01/.test(r3.stdout), 'KS2-06 escaped pipe: status "dropped" read (no missing-card warning)');

// KS2-13: gate listed explicitly in depends, gate card in review → still not delivered
const des = join(full, 'docs/board/cards/03-des.md');
let desTxt = readFileSync(des, 'utf8');
desTxt = desTxt.replace(/(## DES-03[^\n]*\n> status: )\w[\w-]*/, '$1review');
writeFileSync(des, desTxt);
const buildPhase = d3.phases.find((p) => p.gate.includes('DES-03')).id;
writeFileSync(join(full, 'docs/board/cards/40-gat.md'), `---\nid: GAT\ntitle: Gate test\norder: 40\n---\n\n## GAT-01 · explicit gate\n> status: todo | priority: P0 | layer: core | size: S | phase: ${buildPhase} | depends: DES-03\n`);
board(full);
const d4 = data(full);
const g = d4.tasks.find((t) => t.id === 'GAT-01');
const des3 = d4.tasks.find((t) => t.id === 'DES-03');
ok(des3.status === 'review' && des3.delivered === false && g.gated.includes('DES-03') && !g.ready, `KS2-13 explicit gate in review still holds (gated=${g.gated}, ready=${g.ready})`);
// ── trial fixes (scaffold) ──
const arc = readFileSync(join(full, 'docs/board/cards/01-arc.md'), 'utf8');
const env = readFileSync(join(full, 'docs/board/cards/02-env.md'), 'utf8');
ok(/## ARC-02 · Choose the stack\n> status: decision/.test(arc) && /## ENV-01[^\n]*\n> [^\n]*\| depends: ARC-02\n/.test(env), 'trial: preset none adds ARC-02 and ENV-01 waits on it');
const dn = join(SCR, 'b2-dotnet');
scaffold(dn, ['--preset', 'dotnet']);
ok(!/ARC-02/.test(readFileSync(join(dn, 'docs/board/cards/01-arc.md'), 'utf8')) && !/depends/.test(readFileSync(join(dn, 'docs/board/cards/02-env.md'), 'utf8').split('## ENV-02')[0]) && board(dn, '--check').status === 0, 'trial: preset dotnet has no ARC-02, clean board');
ok(!/S101 \| \|/.test(readFileSync(join(full, 'docs/design/screens.md'), 'utf8')), 'trial: no empty example row in screens.md');
const outer = join(SCR, 'b2-outer');
if (existsSync(outer)) rmSync(outer, { recursive: true, force: true });
mkdirSync(outer, { recursive: true });
execFileSync('git', ['init', '-q'], { cwd: outer });
const nested = execFileSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', join(outer, 'app'), '--name', 'N', '--lang', 'en'], { encoding: 'utf8', env: ENV });
ok(!existsSync(join(outer, 'app', '.git')) && /already inside/.test(nested), 'trial: no nested git repository');
// KS3-01: any git error other than "not a git repository" means no git init
const badCfg = join(SCR, 'bad.gitconfig');
writeFileSync(badCfg, '[broken\n');
const unsureDir = join(SCR, 'b3-unsure');
if (existsSync(unsureDir)) rmSync(unsureDir, { recursive: true, force: true });
const unsure = execFileSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', unsureDir, '--name', 'U', '--lang', 'en'], { encoding: 'utf8', env: { ...ENV, GIT_CONFIG_GLOBAL: badCfg } });
ok(!existsSync(join(unsureDir, '.git')) && /could not tell/.test(unsure), 'KS3-01 git error other than "not a repository": no git init');

// ── delivery: PR template, testing.md, checks and coverage ──
const cfgOf = (d) => JSON.parse(readFileSync(join(d, '.project/config.json'), 'utf8'));
const light = join(SCR, 'b2-light');
const lc = cfgOf(light).delivery;
ok(lc && lc.host === null && lc.merge === 'squash' && lc.coverage === null && JSON.stringify(lc.checks) === '["node tools/board/build-board.mjs --check"]', 'delivery: defaults (host null, squash, board check only, no coverage)');
ok(existsSync(join(light, '.github/pull_request_template.md')) && existsSync(join(light, 'docs/testing.md')) && existsSync(join(light, 'tools/checks/run-checks.mjs')), 'delivery: PR template, testing.md and run-checks.mjs created');
ok(/ARC-02 records the test tools/.test(readFileSync(join(light, 'docs/testing.md'), 'utf8')) && /delivery\.checks/.test(readFileSync(join(light, 'docs/board/cards/01-arc.md'), 'utf8')), 'delivery: preset none leaves the test tools and checks to ARC-02');
const rc = (d) => spawnSync('node', [join(d, 'tools/checks/run-checks.mjs')], { cwd: d, encoding: 'utf8' });
let c1 = rc(light);
ok(c1.status === 0 && /PASS  node tools\/board/.test(c1.stdout), `delivery: run-checks passes on a clean project (exit ${c1.status})`);
const dnc = cfgOf(dn).delivery;
ok(JSON.stringify(dnc.checks) === '["dotnet build","dotnet test","node tools/board/build-board.mjs --check"]' && /xUnit/.test(readFileSync(join(dn, 'docs/testing.md'), 'utf8')), 'delivery: dotnet preset checks and testing lines');
const dc = join(SCR, 'b4-dotnet-cov');
scaffold(dc, ['--preset', 'dotnet', '--coverage', '80', '--host', 'local', '--merge', 'rebase']);
const dcc = cfgOf(dc).delivery;
ok(dcc.host === 'local' && dcc.merge === 'rebase' && dcc.coverage.min === 80 && dcc.coverage.report === 'TestResults/coverage' && dcc.checks[1].includes('XPlat Code Coverage'), 'delivery: --coverage swaps in the coverage test command');
const dcText = ['docs/testing.md', 'docs/process.md', 'CLAUDE.md', '.github/pull_request_template.md'].map((f) => readFileSync(join(dc, f), 'utf8')).join('\n');
ok(!/\{\{/.test(dcText) && /At least 80%/.test(dcText) && /Rebase:/.test(dcText), 'delivery: no placeholders left; coverage and merge rule written');
const sc4 = (args, env = ENV) => spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', join(SCR, 'b4-bad'), '--name', 'B', '--no-git', ...args], { encoding: 'utf8', env });
if (existsSync(join(SCR, 'b4-bad'))) rmSync(join(SCR, 'b4-bad'), { recursive: true, force: true });
const badArg = sc4(['--coverage', '120']);
const badHost = sc4(['--host', 'svn']);
const badMerge = sc4(['--merge', 'ff']);
ok(badArg.status === 1 && /--coverage needs a whole percent/.test(badArg.stderr) && badHost.status === 1 && /Unknown host "svn"/.test(badHost.stderr)
  && badMerge.status === 1 && /Unknown merge style/.test(badMerge.stderr) && !existsSync(join(SCR, 'b4-bad')), 'delivery: bad --coverage, --host or --merge refused with its message');
// KS4-07: defaultCoverage in the defaults file
const dz = join(SCR, 'b4-defzero');
if (existsSync(dz)) rmSync(dz, { recursive: true, force: true });
spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', dz, '--name', 'Z', '--no-git'], { env: homeWith('home-zero', { defaultCoverage: 0, defaultHost: 'gitea', defaultMerge: 'merge' }) });
const dzc = cfgOf(dz).delivery;
ok(dzc.coverage === null && dzc.host === 'gitea' && dzc.merge === 'merge', 'KS4-07 defaultCoverage 0 means no minimum; defaultHost and defaultMerge used');
const ds = join(SCR, 'b4-defstr');
if (existsSync(ds)) rmSync(ds, { recursive: true, force: true });
spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', ds, '--name', 'S', '--no-git'], { env: homeWith('home-str', { defaultCoverage: '75' }) });
const badDef = sc4([], homeWith('home-bad', { defaultCoverage: 150 }));
ok(cfgOf(ds).delivery.coverage?.min === 75 && badDef.status === 1 && /defaultCoverage in .*devflow\.json needs a whole percent/.test(badDef.stderr), 'KS4-07 defaultCoverage "75" read; 150 refused naming the file');
// KS4-03: coverage without a preset: ARC-02 asks for the report folder; until then the coverage check fails clearly
const nc = join(SCR, 'b4-nopreset-cov');
scaffold(nc, ['--coverage', '70']);
ok(cfgOf(nc).delivery.coverage.report === null && /delivery\.coverage\.report.*coverage minimum 70%/.test(readFileSync(join(nc, 'docs/board/cards/01-arc.md'), 'utf8')) && board(nc, '--check').status === 0, 'KS4-03 no preset + coverage: ARC-02 criterion for the report, clean board');
const ncr = spawnSync('node', [join(nc, 'tools/checks/run-checks.mjs')], { cwd: nc, encoding: 'utf8' });
ok(ncr.status === 1 && /coverage\.report is not set/.test(ncr.stdout), 'KS4-03 coverage report folder not set: check fails with the reason');
const lst = spawnSync('node', [join(dc, 'tools/checks/run-checks.mjs'), '--list'], { cwd: dc, encoding: 'utf8' });
ok(lst.status === 0 && /^1\. dotnet build/m.test(lst.stdout) && /coverage: at least 80%/.test(lst.stdout), 'delivery: --list prints the checks and the coverage floor');
// run-checks: a failing check stops the run; coverage read from fresh Cobertura reports only
const ck = join(SCR, 'b4-checks');
scaffold(ck, []);
const setDelivery = (patch) => { const c = cfgOf(ck); c.delivery = { ...c.delivery, ...patch }; writeFileSync(join(ck, '.project/config.json'), JSON.stringify(c)); };
setDelivery({ checks: ['node -e "process.exit(3)"', 'node -e "require(\'fs\').writeFileSync(\'never.txt\',\'\')"'] });
c1 = rc(ck);
ok(c1.status === 1 && /FAIL  node -e/.test(c1.stdout) && /exit 3/.test(c1.stdout) && !existsSync(join(ck, 'never.txt')), 'delivery: failing check exits 1 and stops the run');
const writeCov = (rate) => `node -e "const f=require('fs');f.mkdirSync('out/a',{recursive:true});f.writeFileSync('out/a/coverage.cobertura.xml','<?xml version=\\"1.0\\"?><coverage line-rate=\\"${rate}\\" lines-covered=\\"${rate * 100}\\" lines-valid=\\"100\\"></coverage>')"`;
setDelivery({ checks: [writeCov(0.5)], coverage: { min: 80, report: 'out', file: 'coverage.cobertura.xml' } });
c1 = rc(ck);
ok(c1.status === 1 && /FAIL  coverage 50\.0%/.test(c1.stdout), `delivery: coverage below the floor fails (${c1.stdout.trim().split('\n').pop()})`);
setDelivery({ checks: [writeCov(0.9)] });
c1 = rc(ck);
ok(c1.status === 0 && /PASS  coverage 90\.0%/.test(c1.stdout), 'delivery: coverage above the floor passes');
setDelivery({ checks: ['node -e "0"'] });
c1 = rc(ck);
ok(c1.status === 1 && /no coverage\.cobertura\.xml written/.test(c1.stdout), 'delivery: an old coverage report does not count');
// KS4-01: two reports instrumenting the same file are merged line by line (union 100%, not 50% from adding totals);
// a line listed again under <methods> counts once.
const rep2 = (covered) => `<coverage line-rate="0.5" lines-covered="2" lines-valid="4"><packages><package><classes><class name="A" filename="src/a.cs"><methods><method><lines>${covered.map((n) => `<line number="${n}" hits="1" />`).join('')}</lines></method></methods><lines>${[1, 2, 3, 4].map((n) => `<line number="${n}" hits="${covered.includes(n) ? 3 : 0}" branch="False" />`).join('')}</lines></class></classes></package></packages></coverage>`;
writeFileSync(join(ck, 'r1.xml'), rep2([1, 2]));
writeFileSync(join(ck, 'r2.xml'), rep2([3, 4]));
setDelivery({ checks: [`node -e "const f=require('fs');for(const d of ['unit','int']){f.mkdirSync('out/'+d,{recursive:true});f.copyFileSync(d==='unit'?'r1.xml':'r2.xml','out/'+d+'/coverage.cobertura.xml')}"`] });
c1 = rc(ck);
ok(c1.status === 0 && /PASS  coverage 100\.0% \(minimum 80%, 2 reports\)/.test(c1.stdout), `KS4-01 reports merged by line (${(c1.stdout.match(/coverage [\d.]+%[^\n]*/) ?? ['no coverage line'])[0]})`);
// Batch 5 (Codex on 0.3.1): two fresh reports from r1.xml and r2.xml, out/ cleared first.
const twoReports = (x1, x2) => {
  rmSync(join(ck, 'out'), { recursive: true, force: true });
  writeFileSync(join(ck, 'r1.xml'), x1);
  writeFileSync(join(ck, 'r2.xml'), x2);
  return rc(ck);
};
const totals = (c, v) => `<coverage line-rate="${c / v}" lines-covered="${c}" lines-valid="${v}"></coverage>`;
c1 = twoReports(rep2([1, 2, 3, 4]), totals(0, 99));
ok(c1.status === 1 && /has no line elements, so it cannot be merged/.test(c1.stdout), 'KS5-01 a report without lines is not dropped beside one with lines: the check fails');
const withSource = (src, covered) => rep2(covered).replace('<packages>', `<sources><source>${src}</source></sources><packages>`);
c1 = twoReports(withSource('C:\\repo\\src\\A\\', [1, 2, 3, 4]), withSource('C:\\repo\\src\\B\\', []));
ok(c1.status === 1 && /FAIL  coverage 50\.0%/.test(c1.stdout), `KS5-03 the same relative file under two <source> roots counts as two files (${(c1.stdout.match(/coverage [\d.]+%/) ?? ['none'])[0]})`);
c1 = twoReports(totals(1, 1), totals(0, 99));
ok(c1.status === 1 && /FAIL  coverage 1\.0%/.test(c1.stdout), `KS5-04 totals-only reports are added by their counts, not averaged (${(c1.stdout.match(/coverage [\d.]+%/) ?? ['none'])[0]})`);
rmSync(join(ck, 'out'), { recursive: true, force: true });
const ov = join(SCR, 'b5-none');
if (existsSync(ov)) rmSync(ov, { recursive: true, force: true });
execFileSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', ov, '--name', 'O', '--lang', 'en', '--no-git', '--host', 'none', '--coverage', 'none'], { stdio: 'pipe', env: homeWith('home-defaults5', { defaultHost: 'github', defaultCoverage: 80 }) });
ok(cfgOf(ov).delivery.host === null && cfgOf(ov).delivery.coverage === null, 'KS5-06 --host none and --coverage none override the defaults file');
const prSkill = readFileSync(join(KIT, 'skills/pr/SKILL.md'), 'utf8');
const kickoffSkill = readFileSync(join(KIT, 'skills/kickoff/SKILL.md'), 'utf8');
ok(/`merge`: `git switch main`, then `git merge --no-ff/.test(prSkill) && /git branch --show-current/.test(prSkill), 'KS5-02 local merge switches to main first and checks it');
ok(/\*\*`local`:\*\*[^\n]*tick "Remote chosen"/.test(kickoffSkill) && /--host none/.test(kickoffSkill), 'KS5-05/06 kickoff: local ticks "Remote chosen"; host and coverage always passed');
setDelivery({ checks: [] });
ok(rc(ck).status === 2, 'KS4-11 empty delivery.checks is a config error (exit 2)');
setDelivery({ checks: 'dotnet test' });
ok(rc(ck).status === 2, 'delivery: bad delivery.checks is a config error (exit 2)');

// ── trial 2 fixes (kit 0.3.2): code name, README run steps, dotnet front end, PM-01, log lines ──
const sc2 = (d, nameArg, extra = []) => {
  if (existsSync(d)) rmSync(d, { recursive: true, force: true });
  return spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', d, '--name', nameArg, '--summary', 'S', '--lang', 'en', '--preset', 'dotnet', '--no-git', ...extra], { encoding: 'utf8', env: ENV });
};
const read = (d, f) => readFileSync(join(d, f), 'utf8');
const t2 = join(SCR, 't2-taskapi');
let s2 = sc2(t2, 'Task API');
const t2all = ['CLAUDE.md', 'README.md', 'docs/testing.md'].map((f) => read(t2, f)).join('\n');
ok(s2.status === 0 && !/<Name>|\{\{CODE_NAME\}\}/.test(t2all) && /src\/TaskApi\.Web/.test(read(t2, 'CLAUDE.md')) && /tests\/TaskApi\.Tests/.test(read(t2, 'docs/testing.md')) && /code name TaskApi/.test(s2.stdout), 'trial 2: code name made from the name ("Task API" → TaskApi), no <Name> left');
ok(/Node\.js 18/.test(read(t2, 'README.md')) && /run-checks\.mjs/.test(read(t2, 'README.md')) && /dotnet test/.test(read(t2, 'README.md')) && /applicationUrl/.test(read(t2, 'README.md')), 'trial 2: README run steps name Node 18+, dotnet test, run-checks and the URL');
const t2ar = join(SCR, 't2-arabic');
s2 = sc2(t2ar, 'نظام المهام');
ok(s2.status === 0 && /CODE_NAME/.test(s2.stdout.split('placeholders left')[1] ?? '') && /\{\{CODE_NAME\}\}/.test(read(t2ar, 'CLAUDE.md')), 'trial 2: a name with no Latin letters leaves {{CODE_NAME}} for Claude');
s2 = sc2(join(SCR, 't2-given'), 'Orders', ['--code-name', 'Contoso.Orders']);
ok(s2.status === 0 && /src\/Contoso\.Orders\.Web/.test(read(join(SCR, 't2-given'), 'CLAUDE.md')), 'trial 2: --code-name is used as given');
s2 = sc2(join(SCR, 't2-badname'), 'X', ['--code-name', '1-bad name']);
ok(s2.status === 1 && /--code-name/.test(s2.stderr), 'trial 2: a bad --code-name is refused');
ok(!/Blazor Server with MudBlazor for line-of-business UI, unless/.test(read(t2, 'CLAUDE.md')) && /Web API only/.test(read(t2, 'CLAUDE.md')) && /WebApplicationFactory/.test(read(t2, 'docs/testing.md')), 'trial 2: dotnet preset leaves the front end (Blazor or Web API) to an ADR');
const pm = read(t2, 'docs/board/cards/00-pm.md');
ok(!/First requirements/.test(pm.split('## PM-02')[0]) && /requirements known so far/.test(pm.split('## PM-02')[1]), 'trial 2: requirements moved from PM-01 to PM-02');
ok(!/commit or PR/.test(read(t2, 'docs/conventions.md')) && /git log --grep/.test(read(t2, 'docs/conventions.md')) && !/merged to main: <short sha>|PR #<n> opened/.test(readFileSync(join(KIT, 'skills/pr/SKILL.md'), 'utf8')), 'trial 2: no log line waits for a commit hash or PR number');
ok(board(t2, '--check').status === 0, 'trial 2: dotnet "Task API" board is clean');

// ── presets: laravel, nextjs, python (kit 0.4.0) ──
const BOARD = 'node tools/board/build-board.mjs --check';
const presetCases = {
  dotnet: { checks: ['dotnet build', 'dotnet test'], test: 'dotnet test', cov: 'dotnet test --collect:"XPlat Code Coverage" --results-directory TestResults/coverage', file: 'coverage.cobertura.xml', choices: true },
  laravel: { checks: ['php vendor/bin/pint --test', 'php artisan test'], test: 'php artisan test', cov: 'php vendor/bin/phpunit --coverage-cobertura TestResults/coverage/coverage.cobertura.xml', file: 'coverage.cobertura.xml', choices: true },
  nextjs: { checks: ['npm run lint', 'npm test', 'npm run build'], test: 'npm test', cov: 'npm test -- --coverage --coverage.reporter=cobertura --coverage.reportsDirectory=TestResults/coverage', file: 'cobertura-coverage.xml', choices: true },
  python: { checks: ['uv run ruff check .', 'uv run ruff format --check .', 'uv run mypy app', 'uv run pytest'], test: 'uv run pytest', cov: 'uv run pytest --cov=app --cov-report=xml:TestResults/coverage/coverage.xml', file: 'coverage.xml', choices: false },
};
for (const [p, want] of Object.entries(presetCases)) {
  const d = join(SCR, `p-${p}`);
  const r = sc2(d, 'Task API', ['--preset', p]);
  const texts = ['CLAUDE.md', 'README.md', 'docs/testing.md', 'docs/board/cards/02-env.md', '.project/config.json'].map((f) => read(d, f)).join('\n');
  const env1 = read(d, 'docs/board/cards/02-env.md').split('## ENV-02')[0];
  ok(r.status === 0 && !/\{\{|<Name>/.test(texts) && board(d, '--check').status === 0, `preset ${p}: scaffolds with no placeholder left, clean board`);
  ok(JSON.stringify(cfgOf(d).delivery.checks) === JSON.stringify([...want.checks, BOARD]) && existsSync(join(d, '.github/workflows/ci.yml')) && /^\s+run: node tools\/checks\/run-checks\.mjs\s*$/m.test(read(d, '.github/workflows/ci.yml')), `preset ${p}: checks in the config, CI runs run-checks`);
  ok(/^Skeleton: /m.test(env1) && /Decided before the skeleton/.test(env1) === want.choices, `preset ${p}: ENV-01 has the skeleton${want.choices ? ' and the open choices' : ', no open choices'}`);
  const dc2 = join(SCR, `p-${p}-cov`);
  sc2(dc2, 'Task API', ['--preset', p, '--coverage', '80']);
  const cv = cfgOf(dc2).delivery;
  ok(JSON.stringify(cv.checks) === JSON.stringify([...want.checks.map((c) => (c === want.test ? want.cov : c)), BOARD]) && cv.coverage.report === 'TestResults/coverage' && cv.coverage.file === want.file && want.cov.includes('TestResults/coverage'), `preset ${p}: coverage swaps "${want.test}" for the command that writes ${want.file}`);
}
ok(/^\s+php-version-file: \.php-version\s*$/m.test(read(join(SCR, 'p-laravel'), '.github/workflows/ci.yml')) && /Write `\.php-version`/.test(read(join(SCR, 'p-laravel'), 'docs/board/cards/02-env.md')), 'preset laravel: CI sets up the PHP version the skeleton writes to .php-version');
const pyEnv = read(join(SCR, 'p-python'), 'docs/board/cards/02-env.md');
ok(/uv add --dev pytest pytest-cov /.test(pyEnv) && /target_metadata = Base\.metadata/.test(pyEnv) && /Settings\(\)\.database_url/.test(pyEnv), 'preset python: the skeleton installs pytest-cov and wires Alembic to DATABASE_URL and the models');
ok(!/^Skeleton:|Decided before the skeleton/m.test(read(join(SCR, 'b2-light'), 'docs/board/cards/02-env.md')), 'preset none: ENV-01 has no skeleton line and no open choices');

// ── rename to devflow (kit 0.5.0): ~/.claude/project-starter.json is still read when devflow.json is missing ──
const legacyHome = homeWith('home-legacy');
writeFileSync(join(SCR, 'home-legacy', '.claude', 'project-starter.json'), JSON.stringify({ defaultPreset: 'python', defaultReplyLanguage: 'ar-eg' }));
const dl = join(SCR, 'legacy-defaults');
if (existsSync(dl)) rmSync(dl, { recursive: true, force: true });
const lr = spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', dl, '--name', 'T', '--summary', 'S', '--no-git'], { encoding: 'utf8', env: legacyHome });
ok(lr.status === 0 && cfgOf(dl).preset === 'python' && cfgOf(dl).replyLanguage === 'ar-eg', 'rename: scaffold reads project-starter.json when devflow.json is missing');
const bothHome = homeWith('home-both', { defaultPreset: 'nextjs' });
writeFileSync(join(SCR, 'home-both', '.claude', 'project-starter.json'), JSON.stringify({ defaultPreset: 'python' }));
const db2 = join(SCR, 'both-defaults');
if (existsSync(db2)) rmSync(db2, { recursive: true, force: true });
spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', db2, '--name', 'T', '--summary', 'S', '--lang', 'en', '--no-git'], { encoding: 'utf8', env: bothHome });
ok(cfgOf(db2).preset === 'nextjs', 'rename: devflow.json wins over project-starter.json');
const sl = spawnSync('node', [`${KIT}/scripts/set-language.mjs`, 'en', '--global'], { encoding: 'utf8', env: legacyHome });
const slOut = JSON.parse(readFileSync(join(SCR, 'home-legacy', '.claude', 'devflow.json'), 'utf8'));
ok(sl.status === 0 && slOut.defaultReplyLanguage === 'en' && slOut.defaultPreset === 'python', 'rename: set-language --global writes devflow.json, keeping the keys from project-starter.json');
ok(!/project-starter/.test(['CLAUDE.md', 'NEXT.md', 'docs/process.md', 'docs/conventions.md'].map((f) => read(dl, f)).join('\n')), 'rename: a new project names only devflow');

// ── Arabic board, English files: every rendered block takes its direction from its own text ──
const bd = join(SCR, 'bidi-ar');
sc2(bd, 'T', ['--lang', 'ar-eg']);
board(bd);
const bhtml = read(bd, 'docs/board/board.html');
const bdata = JSON.parse(bhtml.match(/<script id="board-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const env01 = bdata.tasks.find((x) => x.id === 'ENV-01');
const blocks = env01.html.match(/<(p|ul|ol|h\d|table|blockquote)\b[^>]*>/g) ?? [];
ok(/<html lang="ar[^"]*" dir="rtl">/.test(bhtml) && blocks.length > 1 && blocks.every((b) => / dir="auto"/.test(b)), 'bidi: an RTL board renders every Markdown block with dir="auto"');
ok(env01.log.length && env01.log.every((e) => !/^<p\b/.test(e.html)), 'bidi: log lines lose their wrapping paragraph');
const client = readFileSync(join(KIT, 'template/core/tools/board/board-client.js'), 'utf8');
ok(!/esc\([\w.?()]*\.title\)/.test(client.replace('esc(document.title)', '')) && /class="log-text" dir="auto"/.test(client), 'bidi: card, phase, section and decision titles are isolated (<bdi>), log text is dir="auto"');

// ── /devflow:update: the kit's tools in an existing project (kit 0.5.2) ──
const upd = (d, ...a) => spawnSync('node', [`${KIT}/scripts/update.mjs`, '--target', d, ...a], { encoding: 'utf8', env: ENV });
const kitVer = JSON.parse(readFileSync(join(KIT, '.claude-plugin/plugin.json'), 'utf8')).version;
const ud = join(SCR, 'upd');
sc2(ud, 'T', ['--preset', 'none']);
const kj = () => JSON.parse(read(ud, '.project/kit.json'));
const toolCount = kj().files ? Object.keys(kj().files).length : 0;
ok(kj().version === kitVer && toolCount >= 10 && Object.keys(kj().files).every((f) => f.startsWith('tools/')) && /Everything is current/.test(upd(ud).stdout), 'update: a new project records the kit version and its tool hashes; nothing to update');
const RC = 'tools/checks/run-checks.mjs', BC = 'tools/board/board.css', BJ = 'tools/board/board-client.js', PJ = 'tools/review/prompt.mjs';
const kitOf = (f) => readFileSync(join(KIT, 'template/core', f), 'utf8');
// An older copy (recorded as the kit wrote it), a local edit, a CRLF copy and a missing file.
const rec = kj();
writeFileSync(join(ud, BC), '/* old */\n'); rec.files[BC] = (await import(`file://${KIT.replace(/\\/g, '/')}/scripts/kit-tools.mjs`)).hashOf('/* old */\n');
writeFileSync(join(ud, '.project/kit.json'), JSON.stringify(rec));
appendFileSync(join(ud, RC), '// local edit\n');
writeFileSync(join(ud, BJ), kitOf(BJ).replace(/\n/g, '\r\n'));
rmSync(join(ud, PJ));
const before = ['CLAUDE.md', '.project/config.json', 'docs/board/cards/02-env.md'].map((f) => read(ud, f)).join('\0');
const dry = upd(ud).stdout;
ok(/update\s+tools\/board\/board\.css/.test(dry) && /changed\s+tools\/checks\/run-checks\.mjs/.test(dry) && /current\s+tools\/board\/board-client\.js/.test(dry) && /add\s+tools\/review\/prompt\.mjs/.test(dry) && read(ud, BC) === '/* old */\n', 'update: dry run sorts files into update, changed, current (CRLF ignored), add, and writes nothing');
const ap = upd(ud, '--apply');
ok(ap.status === 0 && read(ud, BC) === kitOf(BC) && existsSync(join(ud, PJ)) && /\/\/ local edit/.test(read(ud, RC)) && /kept 1: tools\/checks\/run-checks\.mjs/.test(ap.stdout), 'update: --apply writes the older and missing files, keeps the locally edited one');
ok(/changed\s+tools\/checks\/run-checks\.mjs/.test(upd(ud).stdout) && kj().version === kitVer, 'update: a kept edited file is still "changed" next time');
ok(upd(ud, '--apply', '--include', RC).status === 0 && read(ud, RC) === kitOf(RC) && /Everything is current/.test(upd(ud).stdout), 'update: --include replaces an edited file');
ok(['CLAUDE.md', '.project/config.json', 'docs/board/cards/02-env.md'].map((f) => read(ud, f)).join('\0') === before, 'update: cards, CLAUDE.md and the config are never touched');
// A project from before kit.json: differing files are "unknown" until included or --all.
rmSync(join(ud, '.project/kit.json'));
writeFileSync(join(ud, BC), '/* made with an older kit */\n');
const old = upd(ud, '--apply');
ok(/unknown\s+tools\/board\/board\.css/.test(old.stdout) && read(ud, BC) === '/* made with an older kit */\n' && !kj().files[BC] && kj().files[RC], 'update: without kit.json a differing file is unknown and kept; the record is written');
ok(upd(ud, '--apply', '--all').status === 0 && read(ud, BC) === kitOf(BC), 'update: --all replaces unknown files');
const notProject = upd(join(SCR, 'home-empty'));
const badInc = upd(ud, '--include', 'docs/plan.md');
ok(notProject.status === 1 && /config\.json not found/.test(notProject.stderr) && badInc.status === 1 && /not a kit file/.test(badInc.stderr), 'update: refuses a folder without .project/config.json and a non-kit --include');
ok(existsSync(join(KIT, 'skills/update/SKILL.md')) && /scripts\/update\.mjs/.test(readFileSync(join(KIT, 'skills/update/SKILL.md'), 'utf8')) && /\.project\/kit\.json/.test(read(ud, 'docs/conventions.md')), 'update: the skill calls the script; conventions.md describes kit.json');

{
// ── usage kept down (kit 0.6.0): context budget, SessionStart check, slim, machine setup, review settings ──
// A home of its own for each case: HOME, USERPROFILE and CLAUDE_CONFIG_DIR point at it, and this machine's
// Claude Code env (subagent model, auto-compact window, project dir) is left out so it cannot change a result.
const home6 = (name, { devflow, settings } = {}) => {
  const env = homeWith(name, devflow);
  const cfgDir = join(SCR, name, '.claude');
  if (settings) writeFileSync(join(cfgDir, 'settings.json'), JSON.stringify(settings, null, 2));
  for (const k of ['CLAUDE_PROJECT_DIR', 'CLAUDE_CODE_SUBAGENT_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL_FORCE', 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'REVIEW_TOOL', 'REVIEW_MODEL', 'REVIEW_ONCE', 'REVIEW_MIN_LEFT', 'CODEX_HOME', 'CODEX_HOMES']) delete env[k];
  return { ...env, CLAUDE_CONFIG_DIR: cfgDir };
};
const GOOD_ENV = { CLAUDE_CODE_SUBAGENT_MODEL: 'sonnet', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' };
const bloat = (d, n) => appendFileSync(join(d, 'CLAUDE.md'), Array.from({ length: n }, (_, i) => `- state line ${i}: something that happened in a session`).join('\n') + '\n');
const node6 = (script, args, env, opts = {}) => spawnSync('node', [script, ...args], { encoding: 'utf8', env, ...opts });

// Context budget: run-checks --context, and the full run stops at it.
const cbClean = join(SCR, 'ctx-clean'), cbWarn = join(SCR, 'ctx-warn'), cbBig = join(SCR, 'ctx-big');
for (const d of [cbClean, cbWarn, cbBig]) sc2(d, 'T', ['--preset', 'none']);
bloat(cbWarn, 200);
bloat(cbBig, 400);
const rck = (d, ...a) => node6(join(d, 'tools/checks/run-checks.mjs'), a, ENV, { cwd: d });
const rClean = rck(cbClean, '--context'), rWarn = rck(cbWarn, '--context'), rBig = rck(cbBig, '--context');
ok(rClean.status === 0 && /PASS\s+context budget: CLAUDE\.md/.test(rClean.stdout) && !/WARN|FAIL/.test(rClean.stdout), `context: a new project is within budget (exit ${rClean.status})`);
ok(rWarn.status === 0 && /WARN\s+context budget: CLAUDE\.md/.test(rWarn.stdout), 'context: over the warning line warns, exit 0');
ok(rBig.status === 1 && /FAIL\s+context budget: CLAUDE\.md/.test(rBig.stdout), 'context: over the hard limit fails, exit 1');
const full = rck(cbBig);
ok(full.status === 1 && /FAIL\s+context budget/.test(full.stdout) && full.stdout.split('\n').filter((l) => /^(PASS|FAIL)\s/.test(l)).every((l) => /context budget/.test(l)), 'context: the full run stops at the budget before the delivery checks');
const cbOwn = join(SCR, 'ctx-own');
sc2(cbOwn, 'T', ['--preset', 'none']);
bloat(cbOwn, 400);
const ownCfg = cfgOf(cbOwn); ownCfg.context = { instructions: { failLines: 1000, failKB: 100, warnLines: 900, warnKB: 90 } };
writeFileSync(join(cbOwn, '.project/config.json'), JSON.stringify(ownCfg, null, 2));
ok(rck(cbOwn, '--context').status === 0, 'context: .project/config.json → context raises the budget');

// SessionStart check: silence when all is well, one JSON line otherwise, muted by sessionCheck: false.
const SC = join(KIT, 'scripts/session-check.mjs');
const hook = (d, env) => node6(SC, [], env, { input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: d }) });
const goodHome = home6('home-sc-good', { settings: { env: GOOD_ENV } });
const hClean = hook(cbClean, goodHome);
ok(hClean.status === 0 && hClean.stdout === '', `hook: a clean project on a set-up machine prints nothing ("${hClean.stdout.trim()}")`);
const hBig = hook(cbBig, goodHome);
const hLines = hBig.stdout.trim().split('\n');
let hMsg = null; try { hMsg = JSON.parse(hLines[0]).systemMessage; } catch { /* stays null */ }
ok(hBig.status === 0 && hLines.length === 1 && /^devflow: CLAUDE\.md \d+ lines/.test(hMsg ?? '') && /\/devflow:slim/.test(hMsg) && !/machine-setup/.test(hMsg), `hook: an oversized CLAUDE.md gives one JSON line with systemMessage naming /devflow:slim (${hMsg})`);
const hSet = hook(cbClean, home6('home-sc-bare'));
let sMsg = ''; try { sMsg = JSON.parse(hSet.stdout).systemMessage; } catch { /* stays empty */ }
ok(/subagent model/.test(sMsg) && /auto-compact window/.test(sMsg) && /\/devflow:machine-setup/.test(sMsg), 'hook: missing machine settings name /devflow:machine-setup');
ok(hook(cbBig, home6('home-sc-mute', { devflow: { sessionCheck: false } })).stdout === '', 'hook: "sessionCheck": false mutes it');
const memHome = home6('home-sc-mem', { settings: { env: GOOD_ENV } });
const slugDir = join(SCR, 'home-sc-mem', '.claude', 'projects', cbClean.replace(/[^A-Za-z0-9]/g, '-'), 'memory');
mkdirSync(slugDir, { recursive: true });
writeFileSync(join(slugDir, 'MEMORY.md'), Array.from({ length: 260 }, (_, i) => `- [m${i}](m${i}.md) a memory pointer line`).join('\n'));
let mMsg = ''; try { mMsg = JSON.parse(hook(cbClean, memHome).stdout).systemMessage; } catch { /* stays empty */ }
ok(/MEMORY\.md \d+ lines/.test(mMsg), `hook: this project's auto memory index over budget is reported (${mMsg || 'nothing'})`);
ok(hook(join(SCR, 'no-such-dir'), goodHome).stdout === '' && node6(SC, [], goodHome, { input: 'not json' }).status === 0, 'hook: a missing folder or bad input stays silent and never fails');
const hooksJson = JSON.parse(readFileSync(join(KIT, 'hooks/hooks.json'), 'utf8'));
const hk = hooksJson.hooks.SessionStart[0];
ok(hk.matcher === 'startup|clear' && hk.hooks[0].command === 'node' && Array.isArray(hk.hooks[0].args) && /session-check\.mjs$/.test(hk.hooks[0].args[0]), 'hook: hooks.json runs session-check.mjs in exec form on startup and /clear');

// /devflow:slim: backup, then verify that no line was lost.
const SL = join(KIT, 'scripts/slim.mjs');
const slimHome = home6('home-slim');
const sd = join(SCR, 'slim-proj');
sc2(sd, 'T', ['--preset', 'none']);
bloat(sd, 400);
const meas = JSON.parse(node6(SL, ['measure', '--target', sd, '--json'], slimHome).stdout);
ok(meas.rows?.some?.((r) => r.level === 'fail') ?? /fail/.test(JSON.stringify(meas)), 'slim: measure reports the oversized CLAUDE.md');
const bk = node6(SL, ['backup', '--target', sd], slimHome);
const bkDir = bk.stdout.match(/backed up to (.+)$/m)?.[1]?.trim();
ok(bk.status === 0 && bkDir && existsSync(join(bkDir, 'manifest.json')) && bkDir.startsWith(join(SCR, 'home-slim')), 'slim: backup copies the files outside the repository, with a manifest');
// Move the state lines verbatim to docs/history/, as the skill does.
const claudeNow = read(sd, 'CLAUDE.md');
const moved = claudeNow.split('\n').filter((l) => l.startsWith('- state line '));
writeFileSync(join(sd, 'docs/history/2026-12.md'), `# 2026-12\n\n## moved from CLAUDE.md\n\n${moved.join('\n')}\n`);
writeFileSync(join(sd, 'CLAUDE.md'), claudeNow.split('\n').filter((l) => !l.startsWith('- state line ')).join('\n'));
const v1 = node6(SL, ['verify', '--backup', bkDir, '--target', sd], slimHome);
ok(v1.status === 0 && /Every non-empty line/.test(v1.stdout) && /PASS|OK/i.test(v1.stdout), `slim: verify passes when every line was moved (exit ${v1.status})`);
writeFileSync(join(sd, 'docs/history/2026-12.md'), read(sd, 'docs/history/2026-12.md').replace('- state line 7: something that happened in a session\n', ''));
const v2 = node6(SL, ['verify', '--backup', bkDir, '--target', sd], slimHome);
ok(v2.status === 1 && /state line 7/.test(v2.stdout) && /1 line\(s\) lost/.test(v2.stdout), 'slim: verify fails and names a line that is nowhere now');

// /devflow:machine-setup apply: merge with a backup, never drop a key; local enable is git-ignored.
const MS = join(KIT, 'scripts/machine-setup.mjs');
const msHome = home6('home-ms', { settings: { theme: 'dark', env: { MY_VAR: 'x', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '400000' }, enabledPlugins: { 'other@m': true } } });
const msProj = join(SCR, 'ms-proj');
sc2(msProj, 'T', ['--preset', 'none']);
spawnSync('git', ['init', '-q'], { cwd: msProj });
const msBare = join(SCR, 'ms-bare');
rmSync(msBare, { recursive: true, force: true }); mkdirSync(msBare, { recursive: true });
spawnSync('git', ['init', '-q'], { cwd: msBare });
const ma = node6(MS, ['apply', '--env', 'wanted', '--compact', '150000', '--disable', 'big@m', '--enable-in', msProj, '--plugins', 'big@m'], msHome);
const msSet = JSON.parse(readFileSync(join(SCR, 'home-ms', '.claude', 'settings.json'), 'utf8'));
const msLocal = JSON.parse(read(msProj, '.claude/settings.local.json'));
const backups = existsSync(join(SCR, 'home-ms', '.claude', 'devflow-backups', 'settings')) ? (await import('node:fs')).readdirSync(join(SCR, 'home-ms', '.claude', 'devflow-backups', 'settings')) : [];
ok(ma.status === 0 && msSet.theme === 'dark' && msSet.env.MY_VAR === 'x' && msSet.env.CLAUDE_CODE_SUBAGENT_MODEL === 'sonnet' && msSet.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW === '150000' && msSet.enabledPlugins['other@m'] === true && msSet.enabledPlugins['big@m'] === false, 'machine-setup: apply merges env and plugins into the user settings, keeping every other key');
ok(backups.length === 1 && msLocal.enabledPlugins['big@m'] === true && /git: ignored/.test(ma.stdout), 'machine-setup: one backup made; the project enables the plugin locally (a new project already git-ignores the file)');
const mb = node6(MS, ['apply', '--enable-in', msBare, '--plugins', 'big@m'], msHome);
ok(mb.status === 0 && read(msBare, '.gitignore') === '.claude/settings.local.json\n' && /was not ignored/.test(mb.stdout), 'machine-setup: a repository that does not ignore settings.local.json gets it added to .gitignore');
const msBad = node6(MS, ['apply', '--env', 'wanted', '--compact', '5000'], msHome);
const msNone = node6(MS, ['apply'], msHome);
ok(msBad.status === 1 && /100000 or more/.test(msBad.stderr) && msNone.status === 1 && /nothing to apply/.test(msNone.stderr), 'machine-setup: refuses a small compact window and an empty apply');

// /devflow:review-settings: policy, tool, model, the CLAUDE.md rule, older projects, --global.
const RS = join(KIT, 'scripts/review-settings.mjs');
const rsHome = home6('home-rs', { settings: { theme: 'dark' } });
const rsd = join(SCR, 'rs-proj');
sc2(rsd, 'T', ['--preset', 'none']);
const rs = (...a) => node6(RS, [...a, '--target', rsd], rsHome);
const rsShow = JSON.parse(rs('show', '--json').stdout);
ok(rsShow.tool === 'codex' && rsShow.policy === 'required' && rsShow.policySet && rsShow.claudeRule === 'marked', 'review-settings: a new project shows codex, required, a marked CLAUDE.md rule');
const rsDry = rs('off', '--dry-run');
ok(rsDry.status === 0 && cfgOf(rsd).reviewer.policy === 'required' && /\[dry run\]/.test(rsDry.stdout), 'review-settings: --dry-run writes nothing');
const rsOff = rs('off');
ok(rsOff.status === 0 && cfgOf(rsd).reviewer.policy === 'off' && /Independent review: off/.test(read(rsd, 'CLAUDE.md')) && /\/devflow:decision/.test(rsOff.stdout), 'review-settings: off writes the config and the CLAUDE.md rule, and asks for an ADR');
rs('tool', 'agents'); rs('model', 'opus'); rs('optional');
ok(JSON.stringify(cfgOf(rsd).reviewer) === JSON.stringify({ tool: 'agents', model: 'opus', policy: 'optional' }) && /Independent review \(optional\):.*reviewer agent, model opus/.test(read(rsd, 'CLAUDE.md')), 'review-settings: tool, model and policy change together with the rule');
rs('model', 'default');
ok(!('model' in cfgOf(rsd).reviewer) && (read(rsd, 'CLAUDE.md').match(/<!-- review -->/g) ?? []).length === 1, 'review-settings: model default removes the model; one rule block stays');
rs('tool', 'none');
ok(cfgOf(rsd).reviewer.policy === 'off' && cfgOf(rsd).reviewer.tool === 'agents', 'review-settings: tool none turns review off and keeps the tool');
const rsBad = rs('tool', 'gpt');
ok(rsBad.status === 1 && /tool needs one of/.test(rsBad.stderr), 'review-settings: refuses an unknown tool');
// A project from before the markers: the old one-line rule and tool "none".
writeFileSync(join(rsd, 'CLAUDE.md'), read(rsd, 'CLAUDE.md').replace(/<!-- review -->[\s\S]*?<!-- \/review -->/, '- **Independent review:** finished work goes to Codex.'));
const oldCfg = cfgOf(rsd); oldCfg.reviewer = { tool: 'none' };
writeFileSync(join(rsd, '.project/config.json'), JSON.stringify(oldCfg, null, 2));
ok(JSON.parse(rs('show', '--json').stdout).claudeRule === 'old line (no markers)', 'review-settings: an older CLAUDE.md is recognised');
rs('on');
ok(JSON.stringify(cfgOf(rsd).reviewer) === JSON.stringify({ tool: 'codex', policy: 'required' }) && /<!-- review -->\n- \*\*Independent review \(required\)/.test(read(rsd, 'CLAUDE.md')) && !/goes to Codex\.$/m.test(read(rsd, 'CLAUDE.md')), 'review-settings: on turns an old "none" project into codex/required and marks the rule');
const rsG = node6(RS, ['optional', '--global'], rsHome);
node6(RS, ['model', 'gpt-5-codex', '--global'], rsHome);
const rsSet = JSON.parse(readFileSync(join(SCR, 'home-rs', '.claude', 'settings.json'), 'utf8'));
ok(rsG.status === 0 && rsSet.theme === 'dark' && rsSet.pluginConfigs['devflow@biztech'].options.review_policy === 'optional' && rsSet.pluginConfigs['devflow@biztech'].options.reviewer_model === 'gpt-5-codex' && cfgOf(rsd).reviewer.policy === 'required', 'review-settings: --global writes the plugin options for new projects only, keeping other keys');

// Scaffold: review defaults from the plugin options, --show-defaults, --review-policy.
const scHome = home6('home-scd', { settings: { pluginConfigs: { 'devflow@biztech': { options: { review_policy: 'optional', reviewer: 'agents', reviewer_model: 'sonnet' } } } } });
const scHomeBad = home6('home-scd-bad', { settings: { pluginConfigs: { 'devflow@biztech': { options: { review_policy: 'sometimes' } } } } });
const sd6 = (d, env, extra = []) => { if (existsSync(d)) rmSync(d, { recursive: true, force: true }); return spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--target', d, '--name', 'T', '--summary', 'S', '--lang', 'en', '--preset', 'none', '--no-git', ...extra], { encoding: 'utf8', env }); };
const showD = JSON.parse(spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--show-defaults'], { encoding: 'utf8', env: scHome }).stdout);
const showBad = JSON.parse(spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--show-defaults'], { encoding: 'utf8', env: scHomeBad }).stdout);
ok(showD.review.policy === 'optional' && showD.review.tool === 'agents' && showD.review.model === 'sonnet' && showBad.review.policy === 'required' && JSON.stringify(showBad.ignored).includes('sometimes'), 'scaffold: --show-defaults reads the plugin options and reports a bad one as ignored');
const s6 = join(SCR, 'sc-plugdef');
sd6(s6, scHome);
ok(JSON.stringify(cfgOf(s6).reviewer) === JSON.stringify({ tool: 'agents', model: 'sonnet', policy: 'optional' }) && /<!-- review -->\n- \*\*Independent review \(optional\)/.test(read(s6, 'CLAUDE.md')), 'scaffold: the plugin options set the review of a new project');
sd6(s6, scHome, ['--review-policy', 'required', '--reviewer', 'codex', '--model', 'default']);
ok(JSON.stringify(cfgOf(s6).reviewer) === JSON.stringify({ tool: 'codex', policy: 'required' }), 'scaffold: flags win over the plugin options; --model default leaves the model out');
sd6(s6, ENV, ['--reviewer', 'none']);
const sBadPol = sd6(join(SCR, 'sc-badpol'), ENV, ['--review-policy', 'maybe']);
ok(JSON.stringify(cfgOf(s6).reviewer) === JSON.stringify({ tool: 'codex', policy: 'off' }) && /Independent review: off/.test(read(s6, 'CLAUDE.md')) && sBadPol.status !== 0, 'scaffold: --reviewer none means policy off; a bad --review-policy is refused');
const tmpl = read(s6, 'CLAUDE.md');
ok(!/^@\S/m.test(tmpl) && /under 200 lines/.test(tmpl) && /docs\/history\//.test(tmpl) && existsSync(join(s6, 'docs/history/README.md')) && /devflow:sessions/.test(read(s6, 'docs/process.md')), 'template: CLAUDE.md has the budget rule and no @imports; docs/history and the sessions block exist');

// Update: the sessions block of docs/process.md.
const up6 = join(SCR, 'upd-proc');
sc2(up6, 'T', ['--preset', 'none']);
const procOld = read(up6, 'docs/process.md').replace(/\n*<!-- devflow:sessions -->[\s\S]*?<!-- \/devflow:sessions -->\n*/, '\n\n');
writeFileSync(join(up6, 'docs/process.md'), procOld);
const u6 = (...a) => spawnSync('node', [`${KIT}/scripts/update.mjs`, '--target', up6, ...a], { encoding: 'utf8', env: ENV });
ok(/add\s+docs\/process\.md "Keeping usage down"/.test(u6().stdout) && /Context budget:/.test(u6().stdout) && /Review: policy required/.test(u6().stdout), 'update: dry run offers the sessions block and reports budget and review policy');
u6('--apply', '--skip-process');
ok(read(up6, 'docs/process.md') === procOld, 'update: --skip-process leaves docs/process.md alone');
u6('--apply');
const procNew = read(up6, 'docs/process.md');
ok(procNew.indexOf('<!-- devflow:sessions -->') !== -1 && procNew.indexOf('<!-- devflow:sessions -->') < procNew.indexOf('## 9.') && /current\s+docs\/process\.md/.test(u6().stdout), 'update: --apply adds the block before section 9; then it is current');

// ── Codex batch 7 (kit 0.6.1) ──
// KS7-01: verify counts lines: a deleted duplicate or a changed indentation fails.
const sd7 = join(SCR, 'slim7');
sc2(sd7, 'T', ['--preset', 'none']);
appendFileSync(join(sd7, 'CLAUDE.md'), '- dup rule seven\n- dup rule seven\n  - nested rule seven\n');
const slim7 = home6('home-slim7');
const bkOf = (r) => r.stdout.match(/backed up to (.+)$/m)?.[1]?.trim();
const b7a = node6(SL, ['backup', '--target', sd7], slim7);
const b7b = node6(SL, ['backup', '--target', sd7], slim7);
ok(b7a.status === 0 && b7b.status === 0 && bkOf(b7a) !== bkOf(b7b) && existsSync(join(bkOf(b7a), 'manifest.json')) && existsSync(join(bkOf(b7b), 'manifest.json')), 'KS7-02 slim: two backups made one after the other get two folders');
const man7 = JSON.parse(readFileSync(join(bkOf(b7a), 'manifest.json'), 'utf8'));
ok(man7.files.some((f) => /docs[\\/]history[\\/]README\.md$/.test(f.original)) && man7.files.some((f) => /docs[\\/]process\.md$/.test(f.original)), 'KS7-03 slim: the backup holds the destination files under docs/ too');
const c7 = read(sd7, 'CLAUDE.md');
writeFileSync(join(sd7, 'CLAUDE.md'), c7.replace('- dup rule seven\n- dup rule seven\n', '- dup rule seven\n'));
const v7a = node6(SL, ['verify', '--backup', bkOf(b7a), '--target', sd7], slim7);
ok(v7a.status === 1 && /dup rule seven/.test(v7a.stdout), 'KS7-01 slim: deleting one of two equal lines fails the verify');
writeFileSync(join(sd7, 'CLAUDE.md'), c7.replace('  - nested rule seven', '- nested rule seven'));
const v7b = node6(SL, ['verify', '--backup', bkOf(b7a), '--target', sd7], slim7);
ok(v7b.status === 1 && /nested rule seven/.test(v7b.stdout), 'KS7-01 slim: a changed indentation fails the verify');
writeFileSync(join(sd7, 'CLAUDE.md'), c7);
// KS7-03: text lost in a destination that already existed is caught.
const hist7 = read(sd7, 'docs/history/README.md');
writeFileSync(join(sd7, 'docs/history/README.md'), '# History\n');
const v7c = node6(SL, ['verify', '--backup', bkOf(b7a), '--target', sd7], slim7);
ok(v7c.status === 1 && /lost/.test(v7c.stdout), 'KS7-03 slim: overwriting an existing destination fails the verify');
writeFileSync(join(sd7, 'docs/history/README.md'), hist7);
ok(node6(SL, ['verify', '--backup', bkOf(b7a), '--target', sd7], slim7).status === 0, 'slim: verify passes again once everything is back');

// KS7-02: settings backups never overwrite each other (same second, or two projects' settings.local.json).
const ms7 = [msProj, msProj, msBare].map((d) => node6(MS, ['apply', '--enable-in', d, '--plugins', 'k7@m'], msHome).stdout.match(/\(backup: (.+)\)/)?.[1]);
ok(ms7.every((p) => p && existsSync(p)) && new Set(ms7).size === 3, `KS7-02 machine-setup: three settings backups, three files (${ms7.map((p) => p?.split(/[\\/]/).pop()).join(', ')})`);

// KS7-04/05: the hook flags a compact window out of range and no longer asks for FORCE.
let w7 = ''; try { w7 = JSON.parse(hook(cbClean, home6('home-sc-w7', { settings: { env: { ...GOOD_ENV, CLAUDE_CODE_AUTO_COMPACT_WINDOW: '5000' } } })).stdout).systemMessage; } catch { /* stays empty */ }
ok(/auto-compact window/.test(w7), 'KS7-04 hook: a compact window of 5000 is reported');
const noForce = { ...GOOD_ENV }; delete noForce.CLAUDE_CODE_SUBAGENT_MODEL_FORCE;
ok(hook(cbClean, home6('home-sc-nf', { settings: { env: noForce } })).stdout === '', 'KS7-05 hook: FORCE missing (an older Claude Code) is not reported');

// KS7-05: apply --env wanted writes FORCE only for a Claude Code that knows it (a fake claude on PATH).
const fakeBin = (name, version) => {
  const d = join(SCR, name);
  rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'claude'), `#!/bin/sh\necho "${version} (Claude Code)"\n`, { mode: 0o755 });
  writeFileSync(join(d, 'claude.cmd'), `@echo ${version} (Claude Code)\r\n`);
  const env = home6(`home-${name}`);
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k];
  env.PATH = `${d}${process.platform === 'win32' ? ';' : ':'}${dirname(process.execPath)}`;
  return env;
};
const setOf = (name) => JSON.parse(readFileSync(join(SCR, `home-${name}`, '.claude', 'settings.json'), 'utf8'));
const msRun = (env, ...a) => spawnSync(process.execPath, [MS, 'apply', '--env', 'wanted', ...a], { encoding: 'utf8', env });
const fOld = msRun(fakeBin('claude-old', '2.1.100'));
const fNew = msRun(fakeBin('claude-new', '2.1.300'));
const fForce = msRun(fakeBin('claude-old2', '2.1.100'), '--force-model');
ok(fOld.status === 0 && !('CLAUDE_CODE_SUBAGENT_MODEL_FORCE' in setOf('claude-old').env) && /FORCE left out/.test(fOld.stdout) && setOf('claude-old').env.CLAUDE_CODE_SUBAGENT_MODEL === 'sonnet', 'KS7-05 machine-setup: an older Claude Code gets no FORCE, and is told why');
ok(fNew.status === 0 && setOf('claude-new').env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE === '1' && fForce.status === 0 && setOf('claude-old2').env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE === '1', 'KS7-05 machine-setup: 2.1.257+ gets FORCE; --force-model writes it anyway');

// KS7-06: a POSIX absolute @import is counted.
const imp7 = join(SCR, 'imp7');
rmSync(imp7, { recursive: true, force: true }); mkdirSync(imp7, { recursive: true });
writeFileSync(join(imp7, 'extra.md'), 'imported\n');
const posix7 = join(imp7, 'extra.md').replace(/^[A-Za-z]:/, '').replace(/\\/g, '/');
writeFileSync(join(imp7, 'CLAUDE.md'), `# T\n\nSee @${posix7}\n`);
const cbUrl = new URL(`file:///${join(KIT, 'template/core/tools/checks/context-budget.mjs').replace(/\\/g, '/').replace(/^\//, '')}`).href;
const imp7r = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(cbUrl)}); console.log(JSON.stringify(m.instructionFiles(process.argv[1]).map((r) => r.rel)));`, imp7], { encoding: 'utf8', cwd: imp7 });
ok(/extra\.md/.test(imp7r.stdout), `KS7-06 context: @${posix7} is counted (${imp7r.stdout.trim() || imp7r.stderr.trim()})`);

// KS7-07: update still reports the budget rows when the projects folder exists without this project.
const updMem = home6('home-upd7');
mkdirSync(join(SCR, 'home-upd7', '.claude', 'projects', 'some-other-project', 'memory'), { recursive: true });
const u7 = spawnSync('node', [`${KIT}/scripts/update.mjs`, '--target', up6], { encoding: 'utf8', env: updMem });
ok(/Context budget:\r?\n\s+OK\s+CLAUDE\.md: \d+ lines/.test(u7.stdout), 'KS7-07 update: a real budget row is printed when no memory folder matches');

// KS7-08/09: --global shows the defaults exactly as scaffold uses them; model default beats an old devflow.json model.
const g7 = home6('home-g7', { devflow: { defaultReviewer: 'opencode', defaultReviewerModel: 'old-model' }, settings: { theme: 'dark' } });
const g7show = () => JSON.parse(node6(RS, ['show', '--global', '--json'], g7).stdout);
const g7scaf = () => JSON.parse(spawnSync('node', [`${KIT}/scripts/scaffold.mjs`, '--show-defaults'], { encoding: 'utf8', env: g7 }).stdout).review;
const g7a = g7show();
ok(g7a.tool === 'opencode' && g7a.model === 'old-model' && /devflow\.json$/.test(g7a.from.defaultsFile ?? '') && JSON.stringify({ policy: g7a.policy, tool: g7a.tool, model: g7a.model }) === JSON.stringify(g7scaf()), 'KS7-09 review-settings: --global shows devflow.json values, the same as scaffold');
const g7m = node6(RS, ['model', 'default', '--global'], g7);
ok(g7m.status === 0 && /model old-model → default/.test(g7m.stdout) && g7show().model === null && g7scaf().model === null, 'KS7-08 review-settings: model default --global wins over defaultReviewerModel');
const g7bad = home6('home-g7bad', { devflow: { defaultReviewer: 'gpt' } });
const g7b = JSON.parse(node6(RS, ['show', '--global', '--json'], g7bad).stdout);
ok(g7b.tool === 'codex' && g7b.ignored.some((i) => i.startsWith('defaultReviewer="gpt"')), 'KS7-09 review-settings: a bad defaultReviewer is ignored and reported, as scaffold does');

// run-review.sh refuses when review is off (needs Git Bash on Windows; skipped when only another bash is found).
const bashV = spawnSync('bash', ['--version'], { encoding: 'utf8' });
if (bashV.status === 0 && (process.platform !== 'win32' || /msys|cygwin/i.test(bashV.stdout))) {
  const rr = spawnSync('bash', ['tools/review/run-review.sh', '1'], { cwd: s6, encoding: 'utf8', env: ENV });
  ok(rr.status === 1 && /Review is off/.test(rr.stdout), 'run-review: policy off refuses to run');
} else console.log('SKIP  run-review: no Git Bash on PATH');

// ── kit 0.7.0: doctor, help, missed hand-off, default effort ──
const DR = join(KIT, 'scripts/doctor.mjs');
const HP = join(KIT, 'scripts/help.mjs');
const home7 = (name, opts) => { const e = home6(name, opts); delete e.CLAUDE_CODE_EFFORT_LEVEL; return e; };
const drHome = home7('home-dr', { settings: { env: GOOD_ENV } });
const doctor = (d, env = drHome, ...a) => node6(DR, ['--target', d, '--no-tools', ...a], env);
const drJson = (d, env) => { const r = doctor(d, env, '--json'); try { return { status: r.status, ...JSON.parse(r.stdout) }; } catch { return { status: r.status, bad: r.stdout + r.stderr }; } };
const rowsOf = (j) => j.project?.rows ?? [];
const dClean = drJson(cbClean);
ok(dClean.status === 0 && dClean.counts?.fail === 0 && dClean.counts?.warn === 0 && rowsOf(dClean).some((r) => /kit tools current/.test(r.text)), `doctor: a clean project on a set-up machine has no FAIL or WARN (${JSON.stringify(dClean.counts ?? dClean.bad)})`);
const dBig = drJson(cbBig);
ok(dBig.status === 1 && rowsOf(dBig).some((r) => r.level === 'fail' && /CLAUDE\.md/.test(r.text) && r.fix === '/devflow:slim'), 'doctor: an oversized CLAUDE.md is a FAIL naming /devflow:slim, exit 1');
const dTxt = doctor(cbBig);
ok(/^devflow doctor · kit \d/.test(dTxt.stdout) && /FAIL .*CLAUDE\.md.*→ \/devflow:slim/.test(dTxt.stdout) && /Result: 1 FAIL/.test(dTxt.stdout), 'doctor: the text report shows the row, its fix and the result line');
const dNone = drJson(join(SCR, 'home-dr'));
ok(dNone.status === 0 && dNone.project === null && dNone.machine?.length > 0, 'doctor: a folder that is not a project checks only the machine');
ok(node6(DR, ['--bogus'], drHome).status === 2, 'doctor: an unknown argument exits 2');
const dBare = drJson(cbClean, home7('home-dr-bare'));
ok(dBare.machine?.some((r) => r.level === 'warn' && r.fix === '/devflow:machine-setup'), 'doctor: missing machine settings name /devflow:machine-setup');
const dEff = drJson(cbClean, home7('home-dr-eff', { settings: { env: { ...GOOD_ENV, CLAUDE_CODE_EFFORT_LEVEL: 'high' }, modelSettings: { 'm-a': { effortLevel: 'xhigh' } } } }));
ok(dEff.machine?.some((r) => r.level === 'warn' && /CLAUDE_CODE_EFFORT_LEVEL=high/.test(r.text)) && dEff.machine?.some((r) => r.level === 'info' && /m-a xhigh/.test(r.text)), 'doctor: CLAUDE_CODE_EFFORT_LEVEL warns; the saved per-model levels are listed');
const dOld = join(SCR, 'dr-old');
sc2(dOld, 'T', ['--preset', 'none']);
rmSync(join(dOld, 'tools/review/usage.mjs'));
const dOldJ = drJson(dOld);
ok(dOldJ.status === 0 && rowsOf(dOldJ).some((r) => r.level === 'warn' && /kit tools behind/.test(r.text) && r.fix === '/devflow:update'), 'doctor: a missing kit tool file is "kit tools behind" → /devflow:update');
ok(/devflow:deep/.test(read(cbClean, 'CLAUDE.md')) && !rowsOf(dClean).some((r) => /effort rule/.test(r.text)), 'effort rule: a new project\'s CLAUDE.md names devflow:deep and devflow:quick');
writeFileSync(join(dOld, 'CLAUDE.md'), read(dOld, 'CLAUDE.md').replace(/^- \*\*Effort follows the task:\*\*.*\n/m, ''));
const upEff = node6(join(KIT, 'scripts/update.mjs'), ['--target', dOld], drHome);
ok(rowsOf(drJson(dOld)).some((r) => r.level === 'info' && /no effort rule/.test(r.text)) && /Effort rule: CLAUDE\.md does not name devflow:deep/.test(upEff.stdout), 'effort rule: doctor and update point out a CLAUDE.md without it');
writeFileSync(join(dOld, '.project/config.json'), '{ not json');
ok(drJson(dOld).status === 1, 'doctor: an invalid .project/config.json is a FAIL');

// KS8-02: valid JSON of the wrong shape is a FAIL row with a full report, not a crash.
writeFileSync(join(dOld, '.project/config.json'), 'null');
const dNull = drJson(dOld);
ok(dNull.status === 1 && rowsOf(dNull).some((r) => r.level === 'fail' && /not a JSON object/.test(r.text)), `KS8-02 doctor: config.json "null" is a FAIL row (${dNull.bad ?? 'report'})`);
const strRev = cfgOf(cbClean); strRev.reviewer = 'codex';
writeFileSync(join(dOld, '.project/config.json'), JSON.stringify(strRev));
const dStr = drJson(dOld);
ok(dStr.status === 1 && rowsOf(dStr).some((r) => r.level === 'fail' && /"reviewer" is not an object/.test(r.text)), `KS8-02 doctor: a string reviewer is a FAIL row (${dStr.bad ?? 'report'})`);
const updStr = node6(join(KIT, 'scripts/update.mjs'), ['--target', dOld], drHome);
ok(updStr.status === 0 && /Review: policy required/.test(updStr.stdout), `KS8-02 update: a string reviewer does not crash the report (${updStr.stderr.trim().split('\n')[0] ?? ''})`);
const hNull = home7('home-dr-null');
writeFileSync(join(SCR, 'home-dr-null', '.claude', 'settings.json'), 'null');
const dSetNull = drJson(cbClean, hNull);
ok(dSetNull.status === 1 && dSetNull.machine?.some((r) => r.level === 'fail' && /settings\.json is not a JSON object/.test(r.text)), `KS8-02 doctor: settings.json "null" is a FAIL row (${dSetNull.bad ?? 'report'})`);
const hEnvStr = home7('home-dr-envstr', { settings: { env: 'x' } });
ok(drJson(cbClean, hEnvStr).machine?.some((r) => r.level === 'fail' && /"env" is not an object/.test(r.text)), 'KS8-02 doctor: settings env that is not an object is a FAIL row');

// KS8-09: --target needs a value.
ok(node6(DR, ['--target'], drHome).status === 2 && node6(DR, ['--target', '--json'], drHome).status === 2, 'KS8-09 doctor: --target without a folder (or followed by an option) exits 2');

// Missed hand-off: cards newer than NEXT.md by more than 10 minutes.
const { utimesSync } = await import('node:fs');
const { handoffDue } = await import(pathToFileURL(join(KIT, 'scripts/session-check.mjs')).href);
const ho = join(SCR, 'ho-proj');
sc2(ho, 'T', ['--preset', 'none']);
ok(handoffDue(ho) === null && handoffDue(join(SCR, 'home-dr')) === null, 'handoff: a fresh project, or a folder that is not a project, is not due');
const hourAgo = new Date(Date.now() - 3600e3);
utimesSync(join(ho, 'NEXT.md'), hourAgo, hourAgo);
ok(/cards changed after NEXT\.md/.test(handoffDue(ho) ?? ''), 'handoff: NEXT.md older than a card by an hour is due');
let hoMsg = ''; try { hoMsg = JSON.parse(hook(ho, goodHome).stdout).systemMessage; } catch { /* stays empty */ }
ok(/cards changed after NEXT\.md.*if the last session ended without a hand-off.*→ \/devflow:handoff/.test(hoMsg) && !/slim|machine-setup/.test(hoMsg), `hook: a missed hand-off gives one line naming /devflow:handoff (${hoMsg || 'nothing'})`);
ok(rowsOf(drJson(ho)).some((r) => r.level === 'warn' && /cards changed/.test(r.text) && /\/devflow:handoff, then \/clear/.test(r.fix)), 'doctor: a missed hand-off warns with /devflow:handoff, then /clear');
const tenAgo = new Date(Date.now() - 5 * 60e3);
utimesSync(join(ho, 'NEXT.md'), tenAgo, tenAgo);
ok(handoffDue(ho) === null, 'handoff: a card edited within 10 minutes of NEXT.md is not due');
// KS8-03/04/05: files the board ignores, future times and a cards path that is a file do not count or crash.
const hoCards = join(ho, 'docs/board/cards');
utimesSync(join(ho, 'NEXT.md'), hourAgo, hourAgo);
for (const n of readdirSync(hoCards)) utimesSync(join(hoCards, n), hourAgo, hourAgo);
writeFileSync(join(hoCards, '_notes.md'), 'notes\n');
ok(handoffDue(ho) === null, 'KS8-04 handoff: a _notes.md in the cards folder (ignored by the board) is not a card');
rmSync(join(hoCards, '_notes.md'));
const card0 = readdirSync(hoCards).find((n) => n.endsWith('.md') && !n.startsWith('_'));
const dayAhead = new Date(Date.now() + 24 * 3600e3);
utimesSync(join(hoCards, card0), dayAhead, dayAhead);
ok(handoffDue(ho) === null, 'KS8-03 handoff: a card dated in the future (clock skew) is ignored');
utimesSync(join(hoCards, card0), new Date(), new Date());
ok(/maybe|if the last session/.test(handoffDue(ho) ?? ''), 'KS8-03 handoff: the message is a hint ("if the last session ended without a hand-off")');
const hoFile = join(SCR, 'ho-file');
sc2(hoFile, 'T', ['--preset', 'none']);
rmSync(join(hoFile, 'docs/board/cards'), { recursive: true, force: true });
writeFileSync(join(hoFile, 'docs/board/cards'), 'not a folder\n');
const dHoFile = drJson(hoFile);
ok(dHoFile.project?.rows?.length > 0 && !dHoFile.bad, `KS8-05 doctor: docs/board/cards as a file does not crash the report (${dHoFile.bad ?? 'report'})`);
rmSync(join(ho, 'NEXT.md'));
ok(handoffDue(ho) === 'NEXT.md is missing', 'handoff: a project without NEXT.md is due');

// help: the commands in the project's language, the project state, outside a project.
const hpEn = node6(HP, ['--target', cbClean], home7('home-hp'));
ok(hpEn.status === 0 && /^devflow \d+\.\d+\.\d+: commands/.test(hpEn.stdout) && /Where this project stands:/.test(hpEn.stdout) && /card new\|start\|done/.test(hpEn.stdout) && /doctor/.test(hpEn.stdout) && /\/clear/.test(hpEn.stdout) && /Review: required/.test(hpEn.stdout), 'help: English list with the project state and the review policy');
const hpAr = join(SCR, 'hp-ar');
sc2(hpAr, 'T', ['--preset', 'none']);
const arCfg = cfgOf(hpAr); arCfg.replyLanguage = 'ar-eg'; writeFileSync(join(hpAr, '.project/config.json'), JSON.stringify(arCfg, null, 2));
const hpA = node6(HP, ['--target', hpAr, '--no-board'], home7('home-hp'));
ok(hpA.status === 0 && /الشغل اليومي/.test(hpA.stdout) && /المشروع واقف فين/.test(hpA.stdout) && !/Every day/.test(hpA.stdout), 'help: replyLanguage ar-eg gives the Egyptian Arabic list');
ok(/Every day/.test(node6(HP, ['--target', hpAr, '--lang', 'en', '--no-board'], home7('home-hp')).stdout), 'help: --lang en overrides the project language');
// KS8-10: with the board on, --lang en over an ar-eg project says the board lines stay in ar-eg; no note without --lang.
const hpBoard = node6(HP, ['--target', hpAr, '--lang', 'en'], home7('home-hp')).stdout;
const hpBoardAr = node6(HP, ['--target', hpAr], home7('home-hp')).stdout;
ok(/Every day/.test(hpBoard) && /board lines below are in the project's reply language, ar-eg/.test(hpBoard) && !/بلغة المشروع/.test(hpBoardAr), 'KS8-10 help: --lang over another project language notes that the board lines stay in it');

// KS8-01/06: Git rows. doctor with tools on, a fake claude, and Git on PATH.
const gitPath = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['git'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0].trim();
if (gitPath) {
  const gEnv = fakeBin('claude-dr', '2.1.300');
  gEnv.PATH = `${gEnv.PATH}${process.platform === 'win32' ? ';' : ':'}${dirname(gitPath)}`;
  Object.assign(gEnv, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(SCR, 'empty.gitconfig') });
  writeFileSync(join(SCR, 'empty.gitconfig'), '');
  const drg = join(SCR, 'dr-git');
  sc2(drg, 'T', ['--preset', 'none']);
  const g = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: drg, encoding: 'utf8', env: gEnv });
  g('init', '-q'); g('add', '-A'); g('commit', '-q', '-m', 'init');
  utimesSync(join(drg, 'README.md'), hourAgo, hourAgo); // same content, new stat: a plain git status would rewrite the index
  const idx = join(drg, '.git', 'index');
  const idxBefore = statSync(idx).mtimeMs;
  const drgRun = (env) => { const r = node6(DR, ['--target', drg, '--json'], env); try { return JSON.parse(r.stdout).project.rows; } catch { return []; } };
  const gRows = drgRun(gEnv);
  ok(gRows.some((r) => r.level === 'ok' && r.text === 'git: clean') && statSync(idx).mtimeMs === idxBefore, 'KS8-01 doctor: git status reports clean and leaves .git/index untouched');
  const badGit = drgRun({ ...gEnv, GIT_CONFIG_GLOBAL: badCfg });
  ok(badGit.some((r) => r.level === 'warn' && /git could not read the folder/.test(r.text)) && !badGit.some((r) => r.fix === 'git init'), 'KS8-06 doctor: a Git error other than "not a repository" is reported, without git init');
  const plain = join(SCR, 'dr-nogit');
  sc2(plain, 'T', ['--preset', 'none']);
  const nRows = (() => { const r = node6(DR, ['--target', plain, '--json'], gEnv); try { return JSON.parse(r.stdout).project.rows; } catch { return []; } })();
  ok(nRows.some((r) => r.text === 'not a Git repository' && r.fix === 'git init'), 'KS8-06 doctor: a folder outside Git still says git init');
} else console.log('SKIP  doctor Git rows: no git on PATH');
const hpOut = node6(HP, ['--target', join(SCR, 'home-hp')], home7('home-hp', { devflow: { defaultReplyLanguage: 'ar-eg' } }));
ok(/\/devflow:kickoff/.test(hpOut.stdout) && /الشغل اليومي/.test(hpOut.stdout), 'help: outside a project, the default language and a pointer to /devflow:kickoff');

// machine-setup --effort: the top-level level and the per-model levels already saved; max refused.
const efBin = fakeBin('claude-eff', '2.1.300');
writeFileSync(join(SCR, 'home-claude-eff', '.claude', 'settings.json'), JSON.stringify({ modelSettings: { 'm-a': { effortLevel: 'xhigh', keep: 1 }, 'm-b': { other: 2 } } }));
const efA = spawnSync(process.execPath, [MS, 'apply', '--effort', 'medium'], { encoding: 'utf8', env: efBin });
const efS = setOf('claude-eff');
ok(efA.status === 0 && efS.effortLevel === 'medium' && efS.modelSettings['m-a'].effortLevel === 'medium' && efS.modelSettings['m-a'].keep === 1 && !('effortLevel' in efS.modelSettings['m-b']) && efS.modelSettings['m-b'].other === 2, `machine-setup: --effort medium sets the top-level and the saved per-model levels, keeping other keys (${JSON.stringify(efS)})`);
const efMax = spawnSync(process.execPath, [MS, 'apply', '--effort', 'max'], { encoding: 'utf8', env: efBin });
ok(efMax.status === 1 && /max cannot be saved/.test(efMax.stderr), 'machine-setup: --effort max is refused');
let efStat = null; try { efStat = JSON.parse(spawnSync(process.execPath, [MS, 'status', '--json'], { encoding: 'utf8', env: efBin }).stdout).effort; } catch { /* stays null */ }
ok(efStat?.top === 'medium' && efStat?.models?.['m-a'] === 'medium', `machine-setup: status --json reports the saved effort (${JSON.stringify(efStat)})`);

// Keep devflow itself cheap: short skill descriptions; setup skills are not loaded into context.
const { readdirSync: rd6 } = await import('node:fs');
const skills = rd6(join(KIT, 'skills')).map((n) => ({ n, t: readFileSync(join(KIT, 'skills', n, 'SKILL.md'), 'utf8') }));
const descOf = (t) => (t.match(/^description:\s*(.+)$/m)?.[1] ?? '').replace(/^["']|["']$/g, '');
const longDesc = skills.filter((s) => descOf(s.t).length > 200 || !descOf(s.t));
ok(!longDesc.length, `skills: every description is under 200 characters${longDesc.length ? ` (${longDesc.map((s) => s.n).join(', ')})` : ''}`);
const manual = ['kickoff', 'update', 'slim', 'machine-setup', 'set-language', 'release', 'doctor', 'help'];
ok(manual.every((n) => /^disable-model-invocation:\s*true$/m.test(skills.find((s) => s.n === n)?.t ?? '')), 'skills: kickoff, update, slim, machine-setup, set-language, release, doctor and help are user-only');
const effortOfSkill = (n) => skills.find((s) => s.n === n)?.t.match(/^effort:\s*(\S+)$/m)?.[1] ?? null;
const wantEffort = { deep: 'xhigh', quick: 'low', kickoff: 'high', review: 'high', slim: 'high', summary: 'low', 'review-settings': null, 'set-language': 'low', doctor: 'low', help: 'low', card: null, request: null, question: null, decision: null };
const effBad = Object.entries(wantEffort).filter(([n, v]) => effortOfSkill(n) !== v);
ok(!effBad.length, `skills: effort per skill; none on the skills Claude runs mid-work${effBad.length ? ` (${effBad.map(([n]) => `${n}=${effortOfSkill(n)}`).join(', ')})` : ''}`);
ok(['deep', 'quick'].every((n) => !/^disable-model-invocation:/m.test(skills.find((s) => s.n === n)?.t ?? 'x')) && /^effort:\s*high$/m.test(readFileSync(join(KIT, 'agents/reviewer.md'), 'utf8')), 'skills: deep and quick are model-invocable; the reviewer agent runs at high effort');
ok(['card', 'summary', 'pr'].every((n) => /\/devflow:handoff`, then `\/clear/.test(skills.find((s) => s.n === n)?.t ?? '')), 'skills: card, summary and pr end with the handoff-then-/clear notice');
ok(/^model:\s*sonnet$/m.test(readFileSync(join(KIT, 'agents/reviewer.md'), 'utf8')), 'agents: the reviewer runs on Sonnet');

// ── kit 0.8.0: several Codex accounts (usage.mjs, run-review.sh, doctor) ──
// Fixture accounts: a folder with a session file holding Codex limit figures (and an auth.json that must never show),
// a folder with no session files (a fresh login), a nearly used-up one, and one that does not exist.
const USG = join(KIT, 'template/core/tools/review/usage.mjs');
const SEP8 = process.platform === 'win32' ? ';' : ':';
const cxRoot = join(SCR, 'cx');
rmSync(cxRoot, { recursive: true, force: true });
const now8 = Math.floor(Date.now() / 1000);
const cxAcct = (h, primary, secondary) => {
  mkdirSync(h, { recursive: true });
  if (primary == null) return h;
  const d = join(h, 'sessions', '2026', '12', '05');
  mkdirSync(d, { recursive: true });
  const figures = { limit_id: 'codex', primary: { used_percent: primary, window_minutes: 300, resets_at: now8 + 3 * 3600 }, secondary: { used_percent: secondary, window_minutes: 10080, resets_at: now8 + 3 * 86400 } };
  writeFileSync(join(d, 'rollout-2026-12-05T10-00-00-x.jsonl'), `${JSON.stringify({ type: 'session_meta' })}\n${JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', rate_limits: figures } })}\n`);
  writeFileSync(join(h, 'auth.json'), '{"tokens":{"access_token":"SECRET-TOKEN-XYZ"},"email":"someone@example.com"}');
  return h;
};
const cxOne = cxAcct(join(cxRoot, 'acct-one'), 40, 10), cxTwo = cxAcct(join(cxRoot, 'acct-two')), cxLow = cxAcct(join(cxRoot, 'acct-low'), 90, 50);
const cxMissing = join(cxRoot, 'acct-missing');
const cxBase = home6('home-cx');
cxAcct(join(SCR, 'home-cx', '.codex'), 40, 10);
const usg = (homes, args = [], extra = {}) => node6(USG, args, { ...cxBase, ...(homes ? { CODEX_HOMES: homes.join(SEP8) } : {}), ...extra });
const noSecret = (r) => !/SECRET-TOKEN|example\.com/.test(r.stdout + r.stderr);

// One account (CODEX_HOMES, codexHomes and CODEX_HOME unset): the report of 0.7.0, word for word.
const u1 = usg(null);
ok(u1.status === 0 && /^5-hour  used  40\.0%  left  60\.0%  resets .+\nweekly  used  10\.0%  left  90\.0%  resets .+\n  -> a batch goes only if its estimated use is under 60% \(5-hour\): small batch about 5-15%, normal 15-25%\. Otherwise wait for the reset at .+\n$/.test(u1.stdout) && noSecret(u1), `usage: one account prints the 0.7.0 report (${u1.stdout.trim().split('\n')[0]})`);
const u0 = node6(USG, [], home6('home-cx-none'));
ok(u0.status === 0 && u0.stdout === 'No Codex session files found.\n', 'usage: no ~/.codex prints the 0.7.0 line');
ok(usg(null, [], { CODEX_HOME: cxLow }).stdout.startsWith('5-hour  used  90.0%'), 'usage: one account follows CODEX_HOME');

// Several accounts: each one listed with its folder; the unknown one is picked last; a missing folder is never picked.
const all8 = [cxOne, cxTwo, cxLow, cxMissing];
const uN = usg(all8);
const acctLines = uN.stdout.split('\n').filter((l) => l.startsWith('account '));
ok(uN.status === 0 && acctLines.length === 4 && all8.every((h, i) => acctLines[i] === `account ${h}`) && /used  40\.0%/.test(uN.stdout) && /usage unknown/.test(uN.stdout) && /folder not found \(or not a folder\): log in with CODEX_HOME=<folder> codex login/.test(uN.stdout) && uN.stdout.includes(`most room: ${cxOne} (60% left`) && noSecret(uN), 'usage: several accounts are listed with their folders, never auth.json');
ok(usg(all8, ['--homes']).stdout === all8.map((h) => `${h}\n`).join(''), 'usage: --homes prints the folders in order');
const pk = (homes, ...a) => usg(homes, ['--pick', ...a]);
ok(pk(all8, '25').stdout === `${cxOne}\n` && pk(all8, '25', '--skip', cxOne).stdout === `${cxTwo}\n`, 'usage: --pick takes the most room, then the unknown account');
const pkNone = pk([cxOne, cxLow], '70');
ok(pkNone.status === 1 && pkNone.stdout === '' && /No Codex account has more than 70% left in both windows\. The earliest reset is .+ \(run-review\.sh --at \d\d:\d\d <batch>\)\./.test(pkNone.stderr), `usage: --pick with no room exits 1 with the earliest reset (${pkNone.stderr.trim()})`);
ok(pk([cxLow, cxMissing], '25').status === 1 && pk(all8, '100').status === 2 && usg(all8, ['--bogus']).status === 2, 'usage: a missing folder is never picked; a bad percent or argument exits 2');

// Review batch 9 (0.8.1). KS9-05: the --at hint never wakes before the reset (rounded up to the minute).
const atWant = (() => { const d = new Date(Math.ceil((now8 + 3 * 3600) / 60) * 60000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; })();
ok(pkNone.stderr.includes(`--at ${atWant} <batch>`), `usage: the --at hint is the reset rounded up to the minute (${atWant})`);
// KS9-01: an account with figures for one window only has unknown room: picked after full figures, never when that window is low.
const cxHalf = (h, used) => {
  const d = join(h, 'sessions', '2026', '12', '05');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'rollout-2026-12-05T10-00-00-x.jsonl'), `${JSON.stringify({ type: 'event_msg', payload: { rate_limits: { limit_id: 'codex', primary: { used_percent: used, resets_at: now8 + 3600 } } } })}\n`);
  return h;
};
const cxHalfOk = cxHalf(join(cxRoot, 'acct-half-ok'), 5), cxHalfLow = cxHalf(join(cxRoot, 'acct-half-low'), 90);
const uHalf = usg([cxHalfOk, cxOne]);
ok(pk([cxHalfOk, cxOne], '25').stdout === `${cxOne}\n` && pk([cxHalfOk, cxLow], '25').stdout === `${cxHalfOk}\n` && pk([cxHalfLow, cxLow], '25').status === 1 && /one window has no figures/.test(uHalf.stdout) && uHalf.stdout.includes(`most room: ${cxOne}`), 'usage: one window without figures is unknown room, picked after full figures and never when the other is low');
// KS9-02: a session folder that cannot be read marks that account only; the others are still picked.
const cxBadSess = join(cxRoot, 'acct-badsess');
mkdirSync(cxBadSess, { recursive: true }); writeFileSync(join(cxBadSess, 'sessions'), 'not a folder');
const uBad = usg([cxBadSess, cxOne]);
ok(pk([cxBadSess, cxOne], '25').stdout === `${cxOne}\n` && pk([cxBadSess], '25').status === 1 && pk([cxBadSess, cxOne], '25', '--skip', cxOne).status === 1 && uBad.status === 0 && /session files could not be read \(\w+\): never picked/.test(uBad.stdout) && /^Codex session files could not be read \(\w+\)\.\n$/.test(usg([cxBadSess]).stdout), `usage: an unreadable account is reported and never picked, the others still are (${uBad.stdout.split('\n')[1]})`);
// KS9-03: a file is not an account folder.
const cxFile = join(cxRoot, 'acct-file');
writeFileSync(cxFile, 'x');
ok(pk([cxFile], '25').status === 1 && /folder not found \(or not a folder\)/.test(usg([cxFile, cxOne]).stdout), 'usage: a file given as an account folder is never picked');
// KS9-06: a list with no folder in it is ignored with a note, never 0 accounts.
const cxEmpty = usg(null, ['--homes'], { CODEX_HOMES: SEP8 });
const cxEmptyJson = node6(USG, ['--homes'], home6('home-cx-empty', { devflow: { codexHomes: [] } }));
ok(cxEmpty.stdout === `${join(SCR, 'home-cx', '.codex')}\n` && /CODEX_HOMES lists no folder/.test(cxEmpty.stderr) && cxEmptyJson.stdout === `${join(SCR, 'home-cx-empty', '.codex')}\n` && /"codexHomes" is not a list of folders/.test(cxEmptyJson.stderr), 'usage: an empty CODEX_HOMES or codexHomes is reported and the next source used');

// The list from ~/.claude/devflow.json ("~" expanded); CODEX_HOMES comes first; a bad list is reported and ignored.
const cxJson = home6('home-cx-json', { devflow: { codexHomes: ['~/.codex', cxTwo] } });
ok(node6(USG, ['--homes'], cxJson).stdout === `${join(SCR, 'home-cx-json', '.codex')}\n${cxTwo}\n` && node6(USG, ['--homes'], { ...cxJson, CODEX_HOMES: cxLow }).stdout === `${cxLow}\n`, 'usage: codexHomes in devflow.json, "~" expanded; CODEX_HOMES wins');
const cxBad = node6(USG, ['--homes'], home6('home-cx-bad', { devflow: { codexHomes: 'x' } }));
ok(cxBad.stdout === `${join(SCR, 'home-cx-bad', '.codex')}\n` && /"codexHomes" is not a list/.test(cxBad.stderr), 'usage: a codexHomes that is not a list is reported and the default used');

// doctor: the accounts as an INFO row, a WARN per missing folder and for a bad list; nothing when none are set.
const drCx = drJson(cbClean, { ...home7('home-dr-cx', { settings: { env: GOOD_ENV } }), CODEX_HOMES: [cxOne, cxMissing].join(SEP8) });
ok(drCx.machine?.some((r) => r.level === 'info' && /^Codex accounts: 2 \(CODEX_HOMES\)/.test(r.text)) && drCx.machine?.some((r) => r.level === 'warn' && r.text.includes(cxMissing) && /codex login/.test(r.fix ?? '')), `doctor: Codex accounts row, and a WARN for a missing folder (${JSON.stringify(drCx.machine?.filter((r) => /Codex/.test(r.text)))})`);
const drCxBad = drJson(cbClean, home7('home-dr-cxbad', { settings: { env: GOOD_ENV }, devflow: { codexHomes: 'x' } }));
ok(drCxBad.machine?.some((r) => r.level === 'warn' && /codexHomes/.test(r.text)) && !dClean.machine?.some((r) => /Codex accounts/.test(r.text)), 'doctor: a bad codexHomes warns; no Codex row when no accounts are set');
const drCxFile = drJson(cbClean, { ...home7('home-dr-cxfile', { settings: { env: GOOD_ENV } }), CODEX_HOMES: [cxOne, cxFile].join(SEP8) });
const drCxEmpty = drJson(cbClean, home7('home-dr-cxempty', { settings: { env: GOOD_ENV }, devflow: { codexHomes: [] } }));
ok(drCxFile.machine?.some((r) => r.level === 'warn' && r.text.includes(cxFile)) && drCxEmpty.machine?.some((r) => r.level === 'warn' && /codexHomes/.test(r.text)) && !drCxEmpty.machine?.some((r) => /Codex accounts: 0/.test(r.text)), 'doctor: a file as an account warns; an empty list warns and never shows 0 accounts');

// run-review.sh with a fake codex on PATH: it records CODEX_HOME and its arguments, and hits the usage limit
// for the accounts whose folder contains FAKE_LIMIT.
if (bashV.status === 0 && (process.platform !== 'win32' || /msys|cygwin/i.test(bashV.stdout))) {
  const rr8 = join(SCR, 'rr8');
  sc2(rr8, 'T', ['--preset', 'none']);
  for (const n of [1, 2, 3, 4, 5]) writeFileSync(join(rr8, 'docs', 'reviews', 'batches', `${n}.txt`), `Batch ${n}: review README.md only. Run no builds or tests.\n`);
  const fakeDir = join(SCR, 'fake-codex');
  rmSync(fakeDir, { recursive: true, force: true }); mkdirSync(fakeDir, { recursive: true });
  writeFileSync(join(fakeDir, 'codex'), [
    '#!/bin/sh',
    'echo "home=$CODEX_HOME args=$*" >> "$FAKE_LOG"',
    'out=""; prev=""',
    'for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done',
    'cat > /dev/null',
    // FAKE_NOISE: the limit words early in the transcript (as if quoted from a file read), then another error.
    'if [ -n "$FAKE_NOISE" ]; then echo "file: You’ve hit your usage limit"; i=0; while [ $i -lt 20 ]; do echo "transcript line $i"; i=$((i+1)); done; echo "ERROR: stream disconnected"; exit 1; fi',
    'if [ -n "$FAKE_LIMIT" ]; then case "$CODEX_HOME" in *"$FAKE_LIMIT"*) echo "ERROR: You\u2019ve hit your usage limit. Upgrade to Pro"; exit 1;; esac; fi',
    'echo "# review from $CODEX_HOME" > "$out"',
    '',
  ].join('\n'), { mode: 0o755 });
  const fakeLog = join(fakeDir, 'calls.log');
  const rrEnv = (extra) => {
    const env = { ...cxBase, FAKE_LOG: fakeLog, ...extra };
    const path = Object.keys(env).filter((k) => /^path$/i.test(k)).map((k) => { const v = env[k]; delete env[k]; return v; })[0] ?? '';
    env.PATH = `${fakeDir}${SEP8}${path}`;
    return env;
  };
  const calls = () => (existsSync(fakeLog) ? readFileSync(fakeLog, 'utf8').split('\n').filter(Boolean) : []);
  const rrRun = (n, extra) => spawnSync('bash', ['tools/review/run-review.sh', String(n)], { cwd: rr8, encoding: 'utf8', env: rrEnv(extra) });

  // Several accounts: the first hits the limit, the batch is tried once on the next one; -m reaches codex.
  const rA = rrRun(1, { CODEX_HOMES: [cxOne, cxTwo, cxLow].join(SEP8), FAKE_LIMIT: 'acct-one', REVIEW_MODEL: 'gpt-test' });
  const cA = calls();
  ok(rA.status === 0 && rA.stdout.includes(`batch 1 start (codex, gpt-test, account ${cxOne})`) && rA.stdout.includes(`hit the usage limit on ${cxOne}; trying account ${cxTwo}`) && rA.stdout.includes(`batch 1 exit 0 (account ${cxTwo})`), `run-review: picks the account, names it, and moves to the next one on a usage limit (${rA.stdout.trim().split('\n').slice(-3).join(' | ')})`);
  ok(cA.length === 2 && cA[0].startsWith(`home=${cxOne} `) && cA[1].startsWith(`home=${cxTwo} `) && cA.every((l) => /args=exec -s read-only -m gpt-test -C /.test(l)) && /acct-two/.test(read(rr8, 'docs/reviews/batch-1.md')) && existsSync(join(rr8, 'tools/review/logs/batch-1.limit.log')) && noSecret(rA), `run-review: codex ran read-only with -m on the two accounts (${cA.join(' | ')})`);

  // One account: no pick, no account in the lines, codex keeps the shell's CODEX_HOME; reviewer.model from the config.
  const cfg8 = JSON.parse(read(rr8, '.project/config.json'));
  cfg8.reviewer = { ...cfg8.reviewer, model: 'cfg-model' };
  writeFileSync(join(rr8, '.project/config.json'), JSON.stringify(cfg8, null, 2));
  const rB = rrRun(2, {});
  const cB = calls().slice(2);
  ok(rB.status === 0 && /batch 2 start \(codex, cfg-model\)\n/.test(rB.stdout) && !/account/.test(rB.stdout) && cB.length === 1 && cB[0].startsWith('home= ') && / -m cfg-model /.test(cB[0]), `run-review: one account runs as before, with reviewer.model as -m (${cB.join(' | ')})`);

  // No account with room: stop before codex runs, and free the batch number.
  const rC = rrRun(3, { CODEX_HOMES: [cxLow, cxMissing].join(SEP8) });
  ok(rC.status === 1 && /Stopped before batch 3/.test(rC.stdout) && /No Codex account has more than 25%/.test(rC.stderr) && calls().length === 3 && !existsSync(join(rr8, 'tools/review/logs/batch-3.lock')), 'run-review: no account with room stops before codex runs');

  // Every account at its limit: one retry only, then stop.
  const rD = rrRun(4, { CODEX_HOMES: [cxOne, cxTwo].join(SEP8), FAKE_LIMIT: 'acct-' });
  ok(rD.status !== 0 && calls().length === 5 && /Stopped at batch 4/.test(rD.stdout) && !existsSync(join(rr8, 'docs/reviews/batch-4.md')), `run-review: a second usage limit stops after one retry (${calls().length - 3} calls)`);

  // KS9-04: the limit words inside the transcript, with another error at the end, are not a usage limit: no retry.
  const rE = rrRun(5, { CODEX_HOMES: [cxOne, cxTwo].join(SEP8), FAKE_NOISE: '1' });
  ok(rE.status !== 0 && calls().length === 6 && !/trying account/.test(rE.stdout) && /Stopped at batch 5/.test(rE.stdout), `run-review: the limit words earlier in the log do not trigger the retry (${calls().length - 5} calls)`);

  // KS9-08: nothing the run wrote holds the account's token or email.
  const written = ['tools/review/logs', 'docs/reviews'].flatMap((d) => readdirSync(join(rr8, d)).map((f) => join(rr8, d, f))).filter((f) => statSync(f).isFile());
  ok(written.length > 5 && written.every((f) => !/SECRET-TOKEN|example\.com/.test(readFileSync(f, 'utf8'))), `run-review: no log, prompt or report holds a token or email (${written.length} files checked)`);
} else console.log('SKIP  run-review accounts: no Git Bash on PATH');

}

// ── board --json and --merged-only (for the autopilot) ──
{
  const bj = join(SCR, 'b10-json');
  scaffold(bj);
  const page = join(bj, 'docs/board/board.html');
  if (existsSync(page)) rmSync(page);
  writeFileSync(join(bj, 'docs/board/cards/91-wrk.md'), [
    '---', 'id: WRK', 'title: Work', 'order: 91', 'kind: work', 'description: Test cards.', '---', '',
    '## WRK-01 · First', '> status: review | priority: P0 | layer: core | size: S | phase: 0', '', '- [x] Done', '',
    '## WRK-02 · Second', '> status: todo | priority: P0 | layer: core | size: S | phase: 0 | depends: WRK-01', '', '- [ ] Open', '',
  ].join('\n'));
  const js = (...a) => { const r = board(bj, '--json', ...a); try { return { r, j: JSON.parse(r.stdout) }; } catch { return { r, j: null }; } };
  const a = js();
  const card = (j, id) => j?.cards.find((c) => c.id === id);
  ok(a.r.status === 0 && a.j && a.j.mergedOnly === false && Array.isArray(a.j.queue) && a.j.warnings.length === 0 && a.j.cards.length > 2, `board --json: stdout is only JSON, no warnings (exit ${a.r.status})`);
  ok(a.j?.next === 'WRK-02' && card(a.j, 'WRK-02').ready === true && card(a.j, 'WRK-02').waitingOn.length === 0, `board --json: a card whose dependency is in review is ready (next ${a.j?.next})`);
  ok(!existsSync(page), 'board --json: the page is not written');
  const m = js('--merged-only');
  ok(m.j?.mergedOnly === true && m.j.next !== 'WRK-02' && card(m.j, 'WRK-02').ready === false && card(m.j, 'WRK-02').waitingOn.join() === 'WRK-01' && !m.j.queue.includes('WRK-02'), `board --json --merged-only: a dependency in review still holds the card (next ${m.j?.next})`);
  const md = readFileSync(join(bj, 'docs/board/cards/91-wrk.md'), 'utf8');
  writeFileSync(join(bj, 'docs/board/cards/91-wrk.md'), md.replace('status: review', 'status: done'));
  const d = js('--merged-only');
  ok(d.j?.next === 'WRK-02' && card(d.j, 'WRK-02').ready === true, `board --json --merged-only: a done dependency frees it (next ${d.j?.next})`);
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
