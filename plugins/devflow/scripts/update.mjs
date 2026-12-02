#!/usr/bin/env node
/**
 * Updates the kit's tools in a project made with devflow (tools/board, tools/checks, tools/review) to this
 * version of the kit. Never touches cards, CLAUDE.md, README.md or .project/config.json; in docs/ only the marked block below.
 *
 *   node update.mjs [--target <project dir>]                    dry run: what would change
 *   node update.mjs --apply [--include a,b | --all]             write it
 *
 * Each kit file is one of:
 *   add      missing in the project                              written by --apply
 *   update   unchanged since the kit wrote it (per kit.json)     written by --apply
 *   current  already the same as this kit                       nothing to do
 *   changed  edited in the project since the kit wrote it       written only with --include <path> or --all
 *   unknown  no record (project made before 0.5.2)              written only with --include <path> or --all
 * Files the project added under tools/ are left alone. .project/kit.json records the version and the hashes.
 *
 * Also: the "Keeping usage down" block of docs/process.md (between <!-- devflow:sessions --> and
 * <!-- /devflow:sessions -->) is added or refreshed by --apply (--skip-process leaves it), and the context budget
 * and review policy are reported. CLAUDE.md is never rewritten (/devflow:slim and /devflow:review-settings do that).
 * Node 18+, no packages.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve, extname } from 'node:path';
import { KIT_VERSION, KIT_FILE, KIT_PROCESS, SESSIONS_RE, kitTools, kitRecord, readRecord, toolStates } from './kit-tools.mjs';
import { checkProject, memoryFileOf } from '../template/core/tools/checks/context-budget.mjs';
import { policyOf, RULE_RE } from './review-policy.mjs';

const argv = process.argv.slice(2);
const valueOf = (name) => { const i = argv.indexOf(`--${name}`); return i === -1 ? undefined : argv[i + 1]; };
for (let i = 0; i < argv.length; i++) {
  if (['--target', '--include'].includes(argv[i])) { i++; continue; }
  if (!['--apply', '--all', '--skip-process'].includes(argv[i])) { console.error(`✕ Unknown argument "${argv[i]}". Options: --target <dir> --apply --include a,b --all --skip-process`); process.exit(1); }
}
const target = resolve(valueOf('target') ?? '.');
const apply = argv.includes('--apply');
const all = argv.includes('--all');
const skipProcess = argv.includes('--skip-process');
const include = new Set((valueOf('include') ?? '').split(',').map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean));

if (!existsSync(join(target, '.project', 'config.json'))) {
  console.error(`✕ ${join(target, '.project', 'config.json')} not found: run this from a project made with the kit (or pass --target).`);
  process.exit(1);
}

const recordFile = join(target, KIT_FILE);
let record;
try { record = readRecord(target); } catch (e) { console.error(`✕ ${e.message}`); process.exit(1); }

const kit = kitTools();
for (const p of include) if (!kit.has(p)) { console.error(`✕ --include ${p}: not a kit file. Kit files: ${[...kit.keys()].join(', ')}`); process.exit(1); }

const rows = toolStates(target, record, kit).map((r) => ({
  ...r,
  write: r.state === 'add' || r.state === 'update' || ((r.state === 'changed' || r.state === 'unknown') && (all || include.has(r.rel))),
}));

const from = record.version ?? 'not recorded';
console.log(`devflow tools: project ${from} → kit ${KIT_VERSION}${apply ? '' : ' (dry run)'}`);
for (const r of rows) console.log(`  ${r.state.padEnd(8)} ${r.rel}${r.state !== 'current' && !r.write ? '  (kept: --include it or --all to replace)' : ''}`);
const toWrite = rows.filter((r) => r.write);
const held = rows.filter((r) => !r.write && (r.state === 'changed' || r.state === 'unknown'));

// docs/process.md: the session-hygiene block, between markers. Added before section 9 (or at the end) when missing.
const processFile = join(target, 'docs', 'process.md');
const kitBlock = existsSync(KIT_PROCESS) ? readFileSync(KIT_PROCESS, 'utf8').match(SESSIONS_RE)?.[0] : null;
let processState = 'none';
let processNext = null;
if (kitBlock && existsSync(processFile)) {
  const text = readFileSync(processFile, 'utf8');
  const own = text.match(SESSIONS_RE)?.[0];
  if (own === kitBlock) processState = 'current';
  else if (own) { processState = 'refresh'; processNext = text.replace(SESSIONS_RE, () => kitBlock); }
  else {
    processState = 'add';
    const at = text.search(/^## 9\./m);
    processNext = at === -1 ? `${text.trimEnd()}\n\n${kitBlock}\n` : `${text.slice(0, at).trimEnd()}\n\n${kitBlock}\n\n${text.slice(at)}`;
  }
}
const processWrite = processNext !== null && !skipProcess;
console.log(`  ${(processState === 'none' ? 'skip' : processState).padEnd(8)} docs/process.md "Keeping usage down" block${processState === 'none' ? ' (no docs/process.md)' : processNext !== null && skipProcess ? '  (kept: --skip-process)' : ''}`);

// Reports only: the context budget and the review policy.
function report() {
  let rows = [];
  let memoryFile = null;
  try { memoryFile = memoryFileOf(target); } catch { memoryFile = null; }
  console.log('\nContext budget:');
  try { rows = checkProject(target, { memoryFile }); } catch (e) { console.log(`  could not measure (${e.message})`); }
  for (const r of rows) console.log(`  ${r.level.toUpperCase().padEnd(4)} ${r.text}`);
  if (rows.some((r) => r.level !== 'ok')) console.log('  → over budget: /devflow:slim moves the extra text out verbatim (with a backup).');
  let cfg = {};
  try { cfg = JSON.parse(readFileSync(join(target, '.project', 'config.json'), 'utf8')); } catch { cfg = {}; }
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const rv = isObj(cfg) && isObj(cfg.reviewer) ? cfg.reviewer : {};
  const claude = existsSync(join(target, 'CLAUDE.md')) ? readFileSync(join(target, 'CLAUDE.md'), 'utf8') : '';
  console.log(`Review: policy ${policyOf(rv)}${'policy' in rv || rv.tool === 'none' ? '' : ' (reviewer.policy not set: treated as required)'} · tool ${rv.tool ?? 'codex'}${rv.model ? ` · model ${rv.model}` : ''}`);
  if (!('policy' in rv) || !RULE_RE.test(claude)) console.log('  → /devflow:review-settings sets the policy and marks the CLAUDE.md review rule.');
  if (claude && !/devflow:deep/.test(claude)) console.log('Effort rule: CLAUDE.md does not name devflow:deep / devflow:quick (the "Effort follows the task" line of the kit CLAUDE.md template).');
}

if (!apply) {
  const n = toWrite.length + (processWrite ? 1 : 0);
  console.log(n || held.length
    ? `\n${n} to write with --apply${held.length ? `; ${held.length} kept unless included (changed: edited in the project; unknown: no record, project made before the kit recorded hashes)` : ''}.`
    : '\nEverything is current.');
  report();
  process.exit(0);
}
if (processWrite) writeFileSync(processFile, processNext);

for (const r of toWrite) {
  const dest = join(target, r.rel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, r.kitBuf, extname(r.rel) === '.sh' ? { mode: 0o755 } : undefined);
}
// The record keeps, per file, the hash of what the kit wrote: the new one where the file now matches the kit,
// the old one where an edited file was kept (so it stays "changed" next time).
const files = {};
for (const r of rows) {
  if (r.write || r.state === 'current') files[r.rel] = r.kitHash;
  else if (record.files[r.rel]) files[r.rel] = record.files[r.rel];
}
writeFileSync(recordFile, kitRecord(files));
console.log(`\n✔ wrote ${toWrite.length} file${toWrite.length === 1 ? '' : 's'}${processWrite ? ', docs/process.md' : ''} and ${KIT_FILE} (version ${KIT_VERSION})${held.length ? `; kept ${held.length}: ${held.map((r) => r.rel).join(', ')}` : ''}.`);
report();
