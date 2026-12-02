#!/usr/bin/env node
/**
 * Helpers for /devflow:machine-setup: the Claude Code settings that keep usage down on this machine.
 *
 *   node machine-setup.mjs status [--project <dir>] [--compact 200000|150000] [--json]
 *        Claude Code version, env current vs wanted, plugins (enabled where), MCP servers. Writes nothing.
 *   node machine-setup.mjs apply [--env wanted|K=V,K=V] [--compact <n>] [--force-model] [--disable a@m,b@m]
 *        [--enable-in <project dir> --plugins a@m,b@m]
 *        Backs up, then merges into ~/.claude/settings.json (env, enabledPlugins false) and into
 *        <project>/.claude/settings.local.json (enabledPlugins true). Never drops a key. --env wanted leaves
 *        CLAUDE_CODE_SUBAGENT_MODEL_FORCE out on a Claude Code older than 2.1.257 (or unknown); --force-model writes it anyway.
 *
 * Wanted env: CLAUDE_CODE_SUBAGENT_MODEL=sonnet, CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1 (Claude Code 2.1.257+),
 * CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 (150000 once CLAUDE.md is small). Node 18+, no packages.
 */
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { readSettings, mergeInto, userSettingsFile, configDir } from './user-settings.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0];
const val = (n) => { const i = argv.indexOf(`--${n}`); return i === -1 ? undefined : argv[i + 1]; };
const list = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const fail = (m) => { console.error(`✕ ${m}`); process.exit(1); };
if (!['status', 'apply'].includes(cmd ?? '')) fail('Usage: node machine-setup.mjs status|apply [options] (see the header of this file)');

const compact = val('compact') ?? '200000';
if (!/^\d+$/.test(compact) || Number(compact) < 100000) fail('--compact needs a whole number of tokens, 100000 or more (for example 200000 or 150000).');
const WANTED = { CLAUDE_CODE_SUBAGENT_MODEL: 'sonnet', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1', CLAUDE_CODE_AUTO_COMPACT_WINDOW: compact };
const MIN_FORCE = [2, 1, 257];

// The claude CLI: fixed arguments only. On Windows it may be a .cmd shim, which needs a shell.
const claude = (args) => {
  const r = spawnSync('claude', args, { encoding: 'utf8', shell: process.platform === 'win32', timeout: 60000 });
  return r.status === 0 ? r.stdout : null;
};
const versionOf = (s) => s?.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number) ?? null;
const atLeast = (v, min) => !!v && (v[0] - min[0] || v[1] - min[1] || v[2] - min[2]) >= 0;

if (cmd === 'status') {
  const project = resolve(val('project') ?? '.');
  const userFile = userSettingsFile();
  let user;
  try { user = readSettings(userFile); } catch (e) { fail(e.message); }
  const raw = claude(['--version']);
  const version = versionOf(raw);
  const env = Object.entries(WANTED).map(([k, want]) => ({ key: k, now: user.env?.[k] ?? null, want, ok: String(user.env?.[k] ?? '') === want }));
  let plugins = null;
  try { plugins = JSON.parse(claude(['plugin', 'list', '--json']) ?? 'null'); } catch { plugins = null; }
  // MCP servers: user scope and this project's local scope live in ~/.claude.json, project scope in .mcp.json.
  const claudeJson = [join(configDir(), '.claude.json'), join(homedir(), '.claude.json')].find((f) => existsSync(f));
  let cj = {};
  try { cj = claudeJson ? JSON.parse(readFileSync(claudeJson, 'utf8')) : {}; } catch { cj = {}; }
  const projKey = Object.keys(cj.projects ?? {}).find((k) => resolve(k).toLowerCase() === project.toLowerCase());
  let mcpJson = {};
  try { mcpJson = existsSync(join(project, '.mcp.json')) ? JSON.parse(readFileSync(join(project, '.mcp.json'), 'utf8')) : {}; } catch { mcpJson = {}; }
  const mcp = [
    ...Object.keys(cj.mcpServers ?? {}).map((n) => ({ name: n, scope: 'user (every project)' })),
    ...Object.keys((projKey && cj.projects[projKey].mcpServers) ?? {}).map((n) => ({ name: n, scope: 'local (this project)' })),
    ...Object.keys(mcpJson.mcpServers ?? {}).map((n) => ({ name: n, scope: 'project (.mcp.json)' })),
  ];
  const report = {
    claudeVersion: raw?.trim() ?? null,
    forceSupported: atLeast(version, MIN_FORCE),
    userSettings: userFile,
    env,
    enabledPluginsUser: user.enabledPlugins ?? {},
    plugins: plugins?.map?.((p) => ({ id: p.id ?? p.name, version: p.version, scope: p.scope, enabled: p.enabled })) ?? null,
    mcp,
  };
  if (argv.includes('--json')) { console.log(JSON.stringify(report, null, 2)); process.exit(0); }
  console.log(`Claude Code: ${report.claudeVersion ?? 'not found on PATH'}${report.forceSupported ? '' : ` (CLAUDE_CODE_SUBAGENT_MODEL_FORCE needs ${MIN_FORCE.join('.')} or later: update Claude Code first)`}`);
  console.log(`User settings: ${userFile}`);
  console.log('Env (current → wanted):');
  for (const e of env) console.log(`  ${e.ok ? 'ok  ' : 'SET '} ${e.key}: ${e.now ?? '(not set)'} → ${e.want}`);
  console.log('Plugins installed (claude plugin list):');
  if (!report.plugins) console.log('  (could not run "claude plugin list --json")');
  else for (const p of report.plugins) console.log(`  ${p.enabled ? 'on ' : 'off'}  ${p.id}  ${p.version ?? ''}  scope ${p.scope ?? '?'}${p.id in report.enabledPluginsUser ? `  (user settings: ${report.enabledPluginsUser[p.id]})` : ''}`);
  console.log('MCP servers:');
  if (!mcp.length) console.log('  none configured');
  for (const m of mcp) console.log(`  ${m.name}  ${m.scope}`);
  process.exit(0);
}

// apply
const userPatch = {};
const envArg = val('env');
if (envArg) {
  if (envArg === 'wanted') {
    userPatch.env = { ...WANTED };
    // FORCE only where Claude Code knows it (an unknown version counts as too old).
    const v = versionOf(claude(['--version']));
    if (!atLeast(v, MIN_FORCE) && !argv.includes('--force-model')) {
      delete userPatch.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE;
      console.log(`! CLAUDE_CODE_SUBAGENT_MODEL_FORCE left out: Claude Code ${v ? v.join('.') : 'version unknown'}, it needs ${MIN_FORCE.join('.')} or later (update Claude Code, then run this again; --force-model writes it anyway).`);
    }
  } else {
    userPatch.env = {};
    for (const kv of list(envArg)) {
      const m = kv.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
      if (!m) fail(`--env ${kv}: use KEY=value.`);
      userPatch.env[m[1]] = m[2];
    }
  }
}
const disable = list(val('disable'));
for (const id of disable) if (!/^[^@\s]+@[^@\s]+$/.test(id)) fail(`--disable ${id}: use name@marketplace (claude.ai plugins: name@synced).`);
if (disable.length) userPatch.enabledPlugins = Object.fromEntries(disable.map((id) => [id, false]));

const enableIn = val('enable-in');
const enable = list(val('plugins'));
if (enableIn && !enable.length) fail('--enable-in needs --plugins a@m,b@m.');
if (!Object.keys(userPatch).length && !enableIn) fail('nothing to apply: give --env, --disable or --enable-in.');

try {
  if (Object.keys(userPatch).length) {
    const { backup } = mergeInto(userSettingsFile(), userPatch);
    console.log(`✔ ${userSettingsFile()} merged${backup ? ` (backup: ${backup})` : ' (new file)'}`);
    if (userPatch.env) for (const [k, v] of Object.entries(userPatch.env)) console.log(`    env ${k}=${v}`);
    for (const id of disable) console.log(`    enabledPlugins ${id}: false`);
  }
  if (enableIn) {
    const dir = resolve(enableIn);
    if (!existsSync(dir)) fail(`${dir} not found.`);
    const local = join(dir, '.claude', 'settings.local.json');
    const { backup } = mergeInto(local, { enabledPlugins: Object.fromEntries(enable.map((id) => [id, true])) });
    console.log(`✔ ${local} merged${backup ? ` (backup: ${backup})` : ' (new file)'}`);
    for (const id of enable) console.log(`    enabledPlugins ${id}: true`);
    // settings.local.json is personal: it must stay out of Git.
    const inRepo = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: dir, encoding: 'utf8' }).stdout?.trim() === 'true';
    if (inRepo) {
      const ignored = spawnSync('git', ['check-ignore', '-q', '.claude/settings.local.json'], { cwd: dir }).status === 0;
      if (ignored) console.log('    git: ignored ✔');
      else {
        appendFileSync(join(dir, '.gitignore'), `${existsSync(join(dir, '.gitignore')) && !readFileSync(join(dir, '.gitignore'), 'utf8').endsWith('\n') ? '\n' : ''}.claude/settings.local.json\n`);
        console.log('    git: was not ignored → added ".claude/settings.local.json" to .gitignore');
      }
    }
  }
} catch (e) { fail(e.message); }
console.log('Restart Claude Code (or /reload-plugins) for plugin changes; env changes apply to new sessions.');
