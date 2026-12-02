#!/usr/bin/env node
/**
 * Helpers for /devflow:slim: shrink a project's CLAUDE.md (and CLAUDE.local.md, NEXT.md) and its auto memory index
 * (MEMORY.md) by moving text, verbatim, to the files where it belongs. Works on any project, made with devflow or not.
 *
 *   node slim.mjs measure [--target <dir>] [--json]    sizes against the budgets, CLAUDE.md by section, MEMORY.md long lines
 *   node slim.mjs backup  [--target <dir>] [--into a,b]
 *        copies every file text may move from or to (root Markdown, docs/, .claude/, the memory folder, the context
 *        files with their imports, NEXT.md, --into) outside the repository, before anything is changed.
 *   node slim.mjs verify  --backup <dir> [--target <dir>] [--into a,b]
 *        every non-empty line of the backed-up files must exist in the project now at least as many times as before
 *        (trailing spaces ignored, indentation kept); exit 1 if one is missing. Prints the sizes before and after.
 *
 * Backups go to ~/.claude/devflow-backups/<project>/<time>/ with manifest.json (original path of each file).
 * Tokens are bytes / 4; the real count is often about 40% higher. Node 18+, no packages.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync, constants } from 'node:fs';
import { join, resolve, relative, dirname, extname } from 'node:path';
import {
  checkProject, instructionFiles, memoryFileOf, configDir, slugOf, repoRoot, measureFile,
} from '../template/core/tools/checks/context-budget.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0];
const val = (n) => { const i = argv.indexOf(`--${n}`); return i === -1 ? undefined : argv[i + 1]; };
const target = resolve(val('target') ?? '.');
const fail = (m) => { console.error(`✕ ${m}`); process.exit(1); };
const kb = (b) => `${(b / 1024).toFixed(1)} KB`;
const tk = (t) => `~${(t / 1000).toFixed(1)}k tokens`;
if (!['measure', 'backup', 'verify'].includes(cmd ?? '')) fail('Usage: node slim.mjs measure|backup|verify [--target <dir>] [--backup <dir>] [--into a,b] [--json]');
if (!existsSync(target)) fail(`${target} not found.`);

const memoryFile = memoryFileOf(target, readdirSync);
const slimFiles = () => [
  ...instructionFiles(target).map((r) => r.file),
  ...(existsSync(join(target, 'NEXT.md')) ? [join(target, 'NEXT.md')] : []),
];

/** Sections of a Markdown file: heading → size, largest first. */
function sections(file) {
  const out = [];
  let cur = { title: '(before the first heading)', text: '' };
  let fence = false;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!fence && /^#{1,3}\s/.test(line)) { out.push(cur); cur = { title: line.trim(), text: '' }; }
    cur.text += `${line}\n`;
  }
  out.push(cur);
  return out.filter((s) => s.text.trim()).map((s) => ({ title: s.title, lines: s.text.split('\n').length - 1, bytes: Buffer.byteLength(s.text) }));
}

if (cmd === 'measure') {
  const rows = checkProject(target, { memoryFile });
  const report = {
    target,
    rows: rows.map((r) => ({ name: r.name, level: r.level, ...r.size, budget: r.budget })),
    instructionSections: instructionFiles(target).map((r) => ({ file: r.rel, sections: sections(r.file) })),
    memory: memoryFile ? {
      file: memoryFile,
      longLines: readFileSync(memoryFile, 'utf8').split(/\r?\n/).map((l, i) => ({ line: i + 1, chars: l.length })).filter((l) => l.chars > 150).sort((a, b) => b.chars - a.chars),
    } : null,
  };
  if (argv.includes('--json')) { console.log(JSON.stringify(report, null, 2)); process.exit(0); }
  console.log(`Context budget: ${target}`);
  for (const r of rows) console.log(`  ${r.level.toUpperCase().padEnd(4)}  ${r.text}`);
  if (!rows.length) console.log('  no CLAUDE.md, NEXT.md or MEMORY.md found');
  for (const f of report.instructionSections) {
    console.log(`\n${f.file} by section (largest first):`);
    for (const s of [...f.sections].sort((a, b) => b.bytes - a.bytes).slice(0, 25)) console.log(`  ${String(s.lines).padStart(5)} lines  ${kb(s.bytes).padStart(9)}  ${s.title}`);
  }
  if (report.memory) {
    console.log(`\nMEMORY.md: ${report.memory.file}`);
    console.log(report.memory.longLines.length ? `  ${report.memory.longLines.length} index lines over 150 characters (longest: line ${report.memory.longLines[0].line}, ${report.memory.longLines[0].chars})` : '  every index line is short');
  } else console.log('\nMEMORY.md: none found for this project');
  process.exit(0);
}

// ─── backup and verify ───────────────────────────────────────────────────────
// The pool: every file text may move from or to. Markdown and text files at the root, under docs/ and .claude/
// (no dependency folders), the whole memory folder, the instruction files and their imports, NEXT.md, and --into.
const SKIP = new Set(['node_modules', '.git', 'bin', 'obj', 'vendor', 'dist', 'build', '.next', 'devflow-backups']);
const isText = (n) => ['.md', '.txt'].includes(extname(n).toLowerCase());
function walk(dir, add, depth = 0, all = false) {
  if (!existsSync(dir) || depth > 8) return;
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n)) continue;
    const full = join(dir, n);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, add, depth + 1, all);
    else if (all || isText(n)) add(full);
  }
}
const intoList = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
function pool(into, memory) {
  const files = new Set();
  const add = (f) => files.add(resolve(f));
  for (const n of readdirSync(target)) if (isText(n) && statSync(join(target, n)).isFile()) add(join(target, n));
  walk(join(target, 'docs'), add);
  walk(join(target, '.claude'), add);
  if (memory && existsSync(dirname(memory))) walk(dirname(memory), add, 0, true);
  for (const f of slimFiles()) add(f);
  for (const f of into) {
    const p = resolve(target, f);
    if (!existsSync(p)) fail(`--into ${f}: not found.`);
    statSync(p).isDirectory() ? walk(p, add) : add(p);
  }
  return [...files].sort();
}
// A line as it is compared: trailing spaces and CR do not count, leading indentation does.
const linesOf = (text) => text.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
function count(map, text, where) {
  linesOf(text).forEach((l) => {
    const e = map.get(l);
    if (e) e.n++; else map.set(l, { n: 1, where });
  });
}

if (cmd === 'backup') {
  const into = intoList(val('into'));
  const files = pool(into, memoryFile);
  if (!slimFiles().length && !memoryFile) fail('nothing to back up: no CLAUDE.md, NEXT.md or MEMORY.md here.');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const parent = join(configDir(), 'devflow-backups', slugOf(repoRoot(target)));
  mkdirSync(parent, { recursive: true });
  let dir;
  for (let i = 0; ; i++) {
    dir = join(parent, i ? `${stamp}-${i}` : stamp);
    try { mkdirSync(dir); break; } catch (e) { if (e.code !== 'EEXIST' || i > 50) throw e; }
  }
  const slim = new Set(slimFiles().map((f) => resolve(f)).concat(memoryFile ? [resolve(memoryFile)] : []));
  const manifest = { target, made: new Date().toISOString(), memoryFile, into, files: [] };
  files.forEach((f, i) => {
    const copy = `${String(i).padStart(4, '0')}-${f.split(/[\\/]/).pop()}`;
    copyFileSync(f, join(dir, copy), constants.COPYFILE_EXCL);
    manifest.files.push({ original: f, copy, slim: slim.has(f), ...measureFile(f) });
  });
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
  console.log(`✔ ${files.length} files backed up to ${dir}`);
  console.log(`  (the context files, every Markdown file under the root, docs/ and .claude/, and the memory folder: the destinations too)`);
  console.log(`  restore one: copy it back from there (manifest.json names the original path)`);
  process.exit(0);
}

// verify: every non-empty line of the pool before the move must exist at least as many times after it.
const backup = val('backup');
if (!backup || !existsSync(join(backup, 'manifest.json'))) fail('--backup <dir> must be a folder made by "slim.mjs backup" (it holds manifest.json).');
const manifest = JSON.parse(readFileSync(join(backup, 'manifest.json'), 'utf8'));
const extra = intoList(val('into')).filter((f) => !(manifest.into ?? []).includes(f));
const memNow = manifest.memoryFile && existsSync(manifest.memoryFile) ? manifest.memoryFile : null;
const after = new Set(pool([...(manifest.into ?? []), ...extra], manifest.memoryFile ?? memNow));
for (const f of manifest.files) if (existsSync(f.original)) after.add(resolve(f.original));

const was = new Map();
for (const f of manifest.files) count(was, readFileSync(join(backup, f.copy), 'utf8'), f.original);
const now = new Map();
for (const f of after) count(now, readFileSync(f, 'utf8'), f);

const lost = [];
for (const [l, e] of was) {
  const have = now.get(l)?.n ?? 0;
  if (have < e.n) lost.push({ l, missing: e.n - have, where: e.where });
}
if (extra.length) console.log(`! --into ${extra.join(', ')} was not in the backup: what it held before cannot be checked (give --into to backup too).`);
if (lost.length) {
  const n = lost.reduce((a, x) => a + x.missing, 0);
  console.log(`✕ ${n} line(s) of the old files are nowhere now (or fewer times than before):`);
  for (const x of lost.slice(0, 30)) console.log(`    ${x.missing > 1 ? `${x.missing}× ` : ''}${relative(target, x.where).startsWith('..') ? x.where : relative(target, x.where)}: ${x.l.length > 120 ? `${x.l.slice(0, 117)}...` : x.l}`);
  if (lost.length > 30) console.log(`    ... and ${lost.length - 30} more`);
}

console.log('\nBefore → after (tokens are bytes / 4; real counts are often ~40% higher):');
for (const f of manifest.files) {
  const a = measureFile(f.original);
  if (a && a.bytes === f.bytes) continue;
  console.log(`  ${relative(target, f.original).startsWith('..') ? f.original : relative(target, f.original)}: ${f.lines} lines ${kb(f.bytes)} ${tk(f.tokens)} → ${a ? `${a.lines} lines ${kb(a.bytes)} ${tk(a.tokens)}` : 'removed'}`);
}
const every = checkProject(target, { memoryFile: memNow ?? undefined });
console.log('\nBudgets now:');
for (const r of every) console.log(`  ${r.level.toUpperCase().padEnd(4)}  ${r.text}`);
if (lost.length) { console.log(`\n✕ ${lost.reduce((a, x) => a + x.missing, 0)} line(s) lost: put them back (from ${backup}) before going on.`); process.exit(1); }
console.log('\n✔ Every non-empty line of the old files still exists in the project, as many times as before.');
