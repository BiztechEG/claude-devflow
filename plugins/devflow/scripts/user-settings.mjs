/**
 * Reading and merging Claude Code settings files without losing a key, with a backup before every write.
 * Shared by machine-setup.mjs and review-settings.mjs. Node 18+, no packages.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { configDir } from '../template/core/tools/checks/context-budget.mjs';

export { configDir };
export const PLUGIN_ID = 'devflow@biztech';
export const userSettingsFile = () => join(configDir(), 'settings.json');

/** The JSON in file, {} when it does not exist; throws with a clear message when it is not valid JSON. */
export function readSettings(file) {
  if (!existsSync(file)) return {};
  const text = readFileSync(file, 'utf8');
  if (!text.trim()) return {};
  try { return JSON.parse(text); } catch (e) { throw new Error(`${file} is not valid JSON (${e.message}); fix it by hand first, nothing was changed`); }
}

/** Copies file to ~/.claude/devflow-backups/settings/<time>-<name> and returns the copy's path (null when there is no file). */
export function backupFile(file) {
  if (!existsSync(file)) return null;
  const dir = join(configDir(), 'devflow-backups', 'settings');
  mkdirSync(dir, { recursive: true });
  const copy = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${basename(dirname(file)) === '.claude' ? '' : `${basename(dirname(file))}-`}${basename(file)}`);
  copyFileSync(file, copy);
  return copy;
}

/** Deep merge of plain objects: patch keys win, every other key of base stays. */
export function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base?.[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

/** Merges patch into file (backup first) and returns { backup }. */
export function mergeInto(file, patch) {
  const current = readSettings(file);
  const backup = backupFile(file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(merge(current, patch), null, 2)}\n`);
  return { backup };
}

/** devflow's userConfig values on this machine (pluginConfigs in the user settings), or {}. */
export function pluginOptions() {
  try { return readSettings(userSettingsFile()).pluginConfigs?.[PLUGIN_ID]?.options ?? {}; } catch { return {}; }
}
