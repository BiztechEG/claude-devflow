/**
 * Reading and merging Claude Code settings files without losing a key, with a backup before every write.
 * Shared by machine-setup.mjs, review-settings.mjs and scaffold.mjs. Node 18+, no packages.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, constants } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { configDir } from '../template/core/tools/checks/context-budget.mjs';
import { POLICIES, TOOLS } from './review-policy.mjs';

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

/**
 * Copies file to ~/.claude/devflow-backups/settings/<time>-<hash of the full path>-<name> and returns the copy's path
 * (null when there is no file). The hash keeps two projects' settings.local.json apart; an existing copy is never
 * overwritten (a second backup in the same second gets -1, -2, ...).
 */
export function backupFile(file) {
  if (!existsSync(file)) return null;
  const dir = join(configDir(), 'devflow-backups', 'settings');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const hash = createHash('sha256').update(resolve(file).toLowerCase()).digest('hex').slice(0, 8);
  for (let i = 0; ; i++) {
    const copy = join(dir, `${stamp}${i ? `-${i}` : ''}-${hash}-${basename(file)}`);
    try { copyFileSync(file, copy, constants.COPYFILE_EXCL); return copy; } catch (e) { if (e.code !== 'EEXIST' || i > 50) throw e; }
  }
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

/**
 * The kit's defaults file: devflow.json, or project-starter.json (the name before the rename) when it does not exist,
 * in ~/.claude (where set-language.mjs --global writes it). Returns { file, data, exists }; file is where a new one would go.
 */
export function readDefaults() {
  const dir = join(homedir(), '.claude');
  const found = ['devflow.json', 'project-starter.json'].map((n) => join(dir, n)).find((f) => existsSync(f));
  if (!found) return { file: join(dir, 'devflow.json'), data: {}, exists: false };
  try { return { file: found, data: JSON.parse(readFileSync(found, 'utf8') || '{}'), exists: true }; } catch (e) { throw new Error(`${found} is not valid JSON (${e.message}); fix it by hand first`); }
}

/**
 * Review defaults for new projects, as scaffold.mjs uses them and review-settings.mjs --global shows them:
 * plugin options (review_policy, reviewer, reviewer_model) > devflow.json (defaultReviewer, defaultReviewerModel) > built in.
 * A value that is not one of the choices is ignored and listed. reviewer_model set to "" means the tool's own model
 * and also wins over defaultReviewerModel. Returns { review: { policy, tool, model }, from, ignored }.
 */
export function reviewDefaults() {
  const plug = pluginOptions();
  const { file, data, exists } = readDefaults();
  const pick = (v, ok) => (typeof v === 'string' && ok.includes(v.trim().toLowerCase()) ? v.trim().toLowerCase() : undefined);
  const ignored = [['review_policy', POLICIES], ['reviewer', TOOLS]]
    .filter(([k, ok]) => plug[k] !== undefined && plug[k] !== '' && !pick(plug[k], ok)).map(([k]) => `${k}="${plug[k]}"`);
  const fileTool = data.defaultReviewer === undefined ? undefined : pick(data.defaultReviewer, [...TOOLS, 'none']);
  if (data.defaultReviewer !== undefined && !fileTool) ignored.push(`defaultReviewer="${data.defaultReviewer}" in ${file}`);
  let tool = pick(plug.reviewer, TOOLS) ?? fileTool ?? 'codex';
  let policy = pick(plug.review_policy, POLICIES);
  // defaultReviewer "none" (older choice) means review off.
  if (tool === 'none') { tool = 'codex'; policy ??= 'off'; }
  policy ??= 'required';
  const model = typeof plug.reviewer_model === 'string'
    ? plug.reviewer_model.trim() || null
    : (typeof data.defaultReviewerModel === 'string' && data.defaultReviewerModel.trim()) || null;
  return { review: { policy, tool, model }, from: { pluginOptions: Object.keys(plug).length > 0, defaultsFile: exists ? file : null }, ignored };
}
