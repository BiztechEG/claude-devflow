/**
 * The claude CLI as the kit's scripts call it: fixed arguments only. On Windows it may be a .cmd shim, which needs a shell.
 * Node 18+, no packages.
 */
import { spawnSync } from 'node:child_process';

/** stdout of `claude <args>`, or null when it fails or is not on PATH. */
export const claude = (args, timeout = 60000) => {
  const r = spawnSync('claude', args, { encoding: 'utf8', shell: process.platform === 'win32', timeout });
  return r.status === 0 ? r.stdout : null;
};

/** [major, minor, patch] from a version string, or null. */
export const versionOf = (s) => s?.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number) ?? null;

/** v is at least min (both [major, minor, patch]); an unknown version is not. */
export const atLeast = (v, min) => !!v && (v[0] - min[0] || v[1] - min[1] || v[2] - min[2]) >= 0;

/** CLAUDE_CODE_SUBAGENT_MODEL_FORCE needs this Claude Code version or later. */
export const MIN_FORCE = [2, 1, 257];

/** Effort levels a settings file accepts (max is not one of them). */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh'];
