/**
 * The kit's own tools in a project (tools/board, tools/checks, tools/review), shared by scaffold.mjs, update.mjs and doctor.mjs.
 * A project records the kit version and a hash of each tool file as the kit wrote it in .project/kit.json,
 * so an update can tell a file the project changed from one it only has in an older version.
 * Node 18+, no packages.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TOOLS_ROOT = join(PLUGIN, 'template', 'core');
export const KIT_VERSION = JSON.parse(readFileSync(join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version;
export const KIT_FILE = '.project/kit.json';
/** The kit's docs/process.md and its "Keeping usage down" block, between markers, that update.mjs keeps current. */
export const KIT_PROCESS = join(TOOLS_ROOT, 'docs', 'process.md');
export const SESSIONS_RE = /<!-- devflow:sessions -->[\s\S]*?<!-- \/devflow:sessions -->/;

// Line endings do not count: Git may check a file out with CRLF on Windows.
export const hashOf = (buf) => createHash('sha256').update(String(buf).replace(/\r\n?/g, '\n')).digest('hex').slice(0, 16);

/** Map of project-relative path ("tools/board/board.css") → absolute path of the kit's copy. */
export function kitTools() {
  const out = new Map();
  (function walk(dir) {
    for (const n of readdirSync(dir).sort()) {
      const full = join(dir, n);
      if (statSync(full).isDirectory()) walk(full);
      else out.set(relative(TOOLS_ROOT, full).replace(/\\/g, '/'), full);
    }
  })(join(TOOLS_ROOT, 'tools'));
  return out;
}

/** The project's .project/kit.json as { version, files } ({ version: null, files: {} } when missing); throws on invalid JSON. */
export function readRecord(target) {
  const file = join(target, KIT_FILE);
  if (!existsSync(file)) return { version: null, files: {} };
  try { return { version: null, files: {}, ...JSON.parse(readFileSync(file, 'utf8')) }; } catch (e) {
    throw new Error(`${KIT_FILE} is not valid JSON (${e.message}). Fix or delete it (then every file counts as unknown), and run again.`);
  }
}

/**
 * State of each kit tool file in the project against this kit: add (missing), current (same as the kit), update
 * (unchanged since the kit wrote it), changed (edited in the project), unknown (no record). Rows { rel, state, kitBuf, kitHash }.
 */
export function toolStates(target, record = readRecord(target), kit = kitTools()) {
  const rows = [];
  for (const [rel, src] of kit) {
    const kitBuf = readFileSync(src);
    const kitHash = hashOf(kitBuf);
    const dest = join(target, rel);
    let state;
    if (!existsSync(dest)) state = 'add';
    else {
      const own = hashOf(readFileSync(dest));
      if (own === kitHash) state = 'current';
      else if (!record.files[rel]) state = 'unknown';
      else state = record.files[rel] === own ? 'update' : 'changed';
    }
    rows.push({ rel, state, kitBuf, kitHash });
  }
  return rows;
}

export const kitRecord = (files) => `${JSON.stringify({ kit: 'devflow', version: KIT_VERSION, files }, null, 2)}\n`;
