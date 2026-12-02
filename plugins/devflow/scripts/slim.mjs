#!/usr/bin/env node
/**
 * Helpers for /devflow:slim: shrink a project's CLAUDE.md (and CLAUDE.local.md, NEXT.md) and its auto memory index
 * (MEMORY.md) by moving text, verbatim, to the files where it belongs. Works on any project, made with devflow or not.
 *
 *   node slim.mjs measure [--target <dir>] [--json]    sizes against the budgets, CLAUDE.md by section, MEMORY.md long lines
 *   node slim.mjs backup  [--target <dir>]             copies the files (and the memory folder) outside the repository
 *   node slim.mjs verify  --backup <dir> [--target <dir>] [--into a,b]
 *        every non-empty line of each backed-up file must still exist (trimmed) in the new version of that file or in
 *        another Markdown file of the project (root, docs/, the memory folder, and --into); exit 1 if one is missing.
 *        Prints the sizes before and after.
 *
 * Backups go to ~/.claude/devflow-backups/<project>/<time>/ with manifest.json (original path of each file).
 * Tokens are bytes / 4; the real count is often about 40% higher. Node 18+, no packages.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync } from 'node:fs';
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

if (cmd === 'backup') {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = join(configDir(), 'devflow-backups', slugOf(repoRoot(target)), stamp);
  const files = [...slimFiles()];
  if (memoryFile) {
    const memDir = dirname(memoryFile);
    for (const n of readdirSync(memDir)) if (statSync(join(memDir, n)).isFile()) files.push(join(memDir, n));
  }
  if (!files.length) fail('nothing to back up: no CLAUDE.md, NEXT.md or MEMORY.md here.');
  mkdirSync(dir, { recursive: true });
  const manifest = { target, made: new Date().toISOString(), memoryFile, files: [] };
  files.forEach((f, i) => {
    const copy = `${String(i).padStart(3, '0')}-${f.split(/[\\/]/).pop()}`;
    copyFileSync(f, join(dir, copy));
    manifest.files.push({ original: f, copy, ...measureFile(f) });
  });
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`✔ ${files.length} files backed up to ${dir}`);
  console.log(`  restore one: copy it back from there (manifest.json names the original path)`);
  process.exit(0);
}

// verify
const backup = val('backup');
if (!backup || !existsSync(join(backup, 'manifest.json'))) fail('--backup <dir> must be a folder made by "slim.mjs backup" (it holds manifest.json).');
const manifest = JSON.parse(readFileSync(join(backup, 'manifest.json'), 'utf8'));

// Where moved text may now live: every Markdown file at the root and under docs/ (no dependency folders),
// the memory folder, and the files given with --into.
const pool = new Set();
const walk = (dir, depth = 0) => {
  if (!existsSync(dir) || depth > 8) return;
  for (const n of readdirSync(dir)) {
    if (['node_modules', '.git', 'bin', 'obj', 'vendor', 'dist', 'build', '.next'].includes(n)) continue;
    const full = join(dir, n);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, depth + 1);
    else if (['.md', '.txt'].includes(extname(n).toLowerCase())) pool.add(full);
  }
};
for (const n of readdirSync(target)) if (/\.md$/i.test(n) && statSync(join(target, n)).isFile()) pool.add(join(target, n));
walk(join(target, 'docs'));
walk(join(target, '.claude'));
if (manifest.memoryFile && existsSync(dirname(manifest.memoryFile))) walk(dirname(manifest.memoryFile));
for (const f of (val('into') ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
  const p = resolve(target, f);
  if (!existsSync(p)) fail(`--into ${f}: not found.`);
  statSync(p).isDirectory() ? walk(p) : pool.add(p);
}
for (const f of manifest.files) if (existsSync(f.original)) pool.add(f.original);

const have = new Set();
for (const f of pool) for (const l of readFileSync(f, 'utf8').split(/\r?\n/)) if (l.trim()) have.add(l.trim());

let missing = 0;
const sizes = [];
for (const f of manifest.files) {
  const old = readFileSync(join(backup, f.copy), 'utf8').split(/\r?\n/);
  const lost = old.map((l, i) => ({ n: i + 1, l: l.trim() })).filter((x) => x.l && !have.has(x.l));
  if (lost.length) {
    missing += lost.length;
    console.log(`✕ ${f.original}: ${lost.length} line(s) of the old file are nowhere now:`);
    for (const x of lost.slice(0, 20)) console.log(`    old line ${x.n}: ${x.l.length > 120 ? `${x.l.slice(0, 117)}...` : x.l}`);
    if (lost.length > 20) console.log(`    ... and ${lost.length - 20} more`);
  }
  const now = measureFile(f.original);
  sizes.push({ file: f.original, before: f, after: now });
}

console.log('\nBefore → after (tokens are bytes / 4; real counts are often ~40% higher):');
for (const s of sizes) {
  if (s.after && s.after.bytes === s.before.bytes) continue;
  console.log(`  ${relative(target, s.file).startsWith('..') ? s.file : relative(target, s.file)}: ${s.before.lines} lines ${kb(s.before.bytes)} ${tk(s.before.tokens)} → ${s.after ? `${s.after.lines} lines ${kb(s.after.bytes)} ${tk(s.after.tokens)}` : 'removed'}`);
}
const every = checkProject(target, { memoryFile: manifest.memoryFile && existsSync(manifest.memoryFile) ? manifest.memoryFile : undefined });
console.log('\nBudgets now:');
for (const r of every) console.log(`  ${r.level.toUpperCase().padEnd(4)}  ${r.text}`);
if (missing) { console.log(`\n✕ ${missing} line(s) lost: put them back (from ${backup}) before going on.`); process.exit(1); }
console.log('\n✔ Every non-empty line of the old files still exists in the project.');
