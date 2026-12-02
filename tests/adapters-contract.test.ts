import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildAdapterContext, getAdapter } from '../src/adapters/registry.js';
import { DEFAULT_CONFIG, saveConfig } from '../src/config/store.js';
import { handleHookPayload } from '../src/hook-entry.js';

test('Antigravity adapter: dry-run, install, bundled /spec manual-only, and clean uninstall', () => {
  const home = mkdtempSync(join(tmpdir(), 'so-agy-'));
  const ctx = buildAdapterContext({ homeDir: home });
  const agy = getAdapter('antigravity');

  const dry = agy.install(ctx, { dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.ok(dry.changes.length >= 6);
  assert.equal(existsSync(join(home, '.gemini', 'config', 'plugins', 'skill-orchestrator', 'plugin.json')), false);

  const installed = agy.install(ctx);
  assert.equal(installed.dryRun, false);
  const specPath = join(home, '.gemini', 'config', 'plugins', 'skill-orchestrator', 'skills', 'spec', 'SKILL.md');
  assert.ok(existsSync(specPath));
  assert.ok(readFileSync(specPath, 'utf8').includes('disable-model-invocation: true'));

  const uninstall = agy.uninstall(ctx);
  assert.ok(uninstall.changes.length >= 6);
  assert.equal(existsSync(join(home, '.gemini', 'config', 'plugins', 'skill-orchestrator', 'plugin.json')), false);
});

test('Claude Code adapter: install preserves user hooks, PostToolUse + Stop gate monotonic sequence, uninstall clean', async () => {
  const root = mkdtempSync(join(tmpdir(), 'so-claude-'));
  const home = join(root, 'home');
  const ws = join(root, 'workspace');
  const sessionsDir = join(root, 'sessions');
  const cfgPath = join(root, 'config.json');
  mkdirSync(join(home, '.claude'), { recursive: true });
  mkdirSync(ws, { recursive: true });
  writeFileSync(
    join(ws, 'package.json'),
    JSON.stringify({ name: 'demo', scripts: { test: 'node --test', typecheck: 'tsc --noEmit' } }),
    'utf8',
  );
  writeFileSync(
    join(home, '.claude', 'settings.json'),
    JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo user-hook' }] }],
      },
    }),
    'utf8',
  );
  saveConfig({ ...DEFAULT_CONFIG }, cfgPath);

  const claude = getAdapter('claude-code');
  const ctx = buildAdapterContext({ homeDir: home });
  const res = claude.install(ctx);
  assert.ok(res.backups.some((b) => b.endsWith('settings.json.bak')));

  const settingsAfter = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8')) as {
    hooks: Record<string, unknown[]>;
  };
  assert.ok(settingsAfter.hooks.PreToolUse);
  assert.ok(settingsAfter.hooks.UserPromptSubmit);
  assert.ok(settingsAfter.hooks.PostToolUse);
  assert.ok(settingsAfter.hooks.Stop);

  await handleHookPayload(
    {
      hook_event_name: 'PostToolUse',
      session_id: 'claude-s1',
      cwd: ws,
      tool_name: 'Edit',
      tool_input: { file_path: 'src/app.ts' },
    },
    claude,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );

  const stop1 = await handleHookPayload(
    { hook_event_name: 'Stop', session_id: 'claude-s1', cwd: ws },
    claude,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  assert.equal(stop1.decision, 'block');
  assert.ok(String(stop1.reason).includes('npm run typecheck'));
  assert.ok(String(stop1.reason).includes('npm test'));

  const stop2 = await handleHookPayload(
    { hook_event_name: 'Stop', session_id: 'claude-s1', cwd: ws },
    claude,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  assert.equal(stop2.decision, undefined);

  await handleHookPayload(
    {
      hook_event_name: 'PostToolUse',
      session_id: 'claude-s1',
      cwd: ws,
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
      tool_response: { exit_code: 0 },
    },
    claude,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );

  await handleHookPayload(
    { hook_event_name: 'UserPromptSubmit', session_id: 'claude-s1', cwd: ws, prompt: 'check status' },
    claude,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  const stop3 = await handleHookPayload(
    { hook_event_name: 'Stop', session_id: 'claude-s1', cwd: ws },
    claude,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  assert.equal(stop3.decision, undefined);

  claude.uninstall(ctx);
  const settingsFinal = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8')) as {
    hooks: Record<string, unknown[]>;
  };
  assert.ok(settingsFinal.hooks.PreToolUse);
  assert.equal(settingsFinal.hooks.UserPromptSubmit, undefined);
});

test('Codex adapter: appends [mcp_servers.skill_orchestrator] at EOF and byte-cleanly uninstalls', () => {
  const home = mkdtempSync(join(tmpdir(), 'so-codex-'));
  const codexDir = join(home, '.codex');
  mkdirSync(codexDir, { recursive: true });
  const originalToml = 'model = "o4-mini"\n\n[profiles.work]\napproval_policy = "on-request"\n';
  writeFileSync(join(codexDir, 'config.toml'), originalToml, 'utf8');

  const codex = getAdapter('codex');
  const ctx = buildAdapterContext({ homeDir: home });
  codex.install(ctx);

  const afterInstall = readFileSync(join(codexDir, 'config.toml'), 'utf8');
  assert.ok(afterInstall.startsWith(originalToml.trimEnd()));
  assert.ok(afterInstall.includes('[mcp_servers.skill_orchestrator]'));
  assert.ok(afterInstall.indexOf('[mcp_servers.skill_orchestrator]') > afterInstall.indexOf('[profiles.work]'));

  codex.install(ctx);
  const afterReinstall = readFileSync(join(codexDir, 'config.toml'), 'utf8');
  assert.equal(afterReinstall.split('[mcp_servers.skill_orchestrator]').length - 1, 1);

  codex.uninstall(ctx);
  const afterUninstall = readFileSync(join(codexDir, 'config.toml'), 'utf8');
  assert.equal(afterUninstall, originalToml);
});

test('Cursor adapter: installs ~/.cursor/mcp.json + .mdc rule and removes legacy beforeSubmitPrompt hook', () => {
  const home = mkdtempSync(join(tmpdir(), 'so-cursor-'));
  const cursorDir = join(home, '.cursor');
  mkdirSync(cursorDir, { recursive: true });
  writeFileSync(
    join(cursorDir, 'hooks.json'),
    JSON.stringify({
      hooks: {
        beforeSubmitPrompt: [
          { command: 'node /old/skill-orchestrator/dist/hook-entry.js --host cursor' },
          { command: 'echo keep-me' },
        ],
      },
    }),
    'utf8',
  );

  const cursor = getAdapter('cursor');
  const ctx = buildAdapterContext({ homeDir: home });
  cursor.install(ctx);

  assert.ok(existsSync(join(cursorDir, 'mcp.json')));
  assert.ok(existsSync(join(cursorDir, 'rules', 'skill-orchestrator.mdc')));
  const hooksAfter = JSON.parse(readFileSync(join(cursorDir, 'hooks.json'), 'utf8')) as {
    hooks: { beforeSubmitPrompt: { command: string }[] };
  };
  assert.equal(hooksAfter.hooks.beforeSubmitPrompt.length, 1);
  assert.equal(hooksAfter.hooks.beforeSubmitPrompt[0]?.command, 'echo keep-me');
});

test('VS Code & Roo adapters require explicit --workspace and refuse corrupt JSON', () => {
  const root = mkdtempSync(join(tmpdir(), 'so-ws-'));
  const vscode = getAdapter('vscode');
  const roo = getAdapter('roo');

  assert.throws(() => vscode.install(buildAdapterContext({ homeDir: root })), /--workspace/);
  assert.throws(() => roo.install(buildAdapterContext({ homeDir: root })), /--workspace/);

  const ws = join(root, 'repo');
  mkdirSync(ws, { recursive: true });
  vscode.install(buildAdapterContext({ homeDir: root, workspaceDir: ws }));
  assert.ok(existsSync(join(ws, '.vscode', 'mcp.json')));

  writeFileSync(join(ws, '.vscode', 'mcp.json'), '{broken json!!!', 'utf8');
  assert.throws(() => vscode.install(buildAdapterContext({ homeDir: root, workspaceDir: ws })), /corrupt JSON/i);
});
