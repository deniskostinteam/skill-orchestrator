import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { antigravityAdapter } from '../src/adapters/antigravity.js';
import { DEFAULT_CONFIG, saveConfig } from '../src/config/store.js';
import { handleHookPayload } from '../src/hook-entry.js';

test('Antigravity hook: PreInvocation emits BambooGap routing, cancels stale skills on turn 2, separates manual-only /spec', async () => {
  const root = mkdtempSync(join(tmpdir(), 'so-agy-hook-'));
  const home = join(root, 'home');
  const sessionsDir = join(root, 'sessions');
  const cfgPath = join(root, 'config.json');
  saveConfig({ ...DEFAULT_CONFIG }, cfgPath);

  const skillsDir = join(home, '.gemini', 'config', 'skills');
  mkdirSync(join(skillsDir, 'frontend-design'), { recursive: true });
  mkdirSync(join(skillsDir, 'postgres-patterns'), { recursive: true });
  mkdirSync(join(skillsDir, 'systematic-debugging'), { recursive: true });
  mkdirSync(join(skillsDir, 'spec'), { recursive: true });

  writeFileSync(
    join(skillsDir, 'frontend-design', 'SKILL.md'),
    '---\nname: frontend-design\ndescription: Glassmorphism UI design, CSS layout, and responsive web interfaces.\n---\n',
    'utf8',
  );
  writeFileSync(
    join(skillsDir, 'postgres-patterns', 'SKILL.md'),
    '---\nname: postgres-patterns\ndescription: PostgreSQL SQL optimization, indexing, and database migrations.\n---\n',
    'utf8',
  );
  writeFileSync(
    join(skillsDir, 'systematic-debugging', 'SKILL.md'),
    '---\nname: systematic-debugging\ndescription: Root-cause diagnosis for crashes, build errors, and failing tests.\n---\n',
    'utf8',
  );
  writeFileSync(
    join(skillsDir, 'spec', 'SKILL.md'),
    '---\nname: spec\ndescription: Build a concise technical specification for a project idea.\ndisable-model-invocation: true\nkeywords: [spec, specification]\n---\n',
    'utf8',
  );

  const t1 = await handleHookPayload(
    {
      hook_event_name: 'PreInvocation',
      conversation_id: 'agy-conv-1',
      user_prompt: 'Сделай красивый интерфейс и дизайн кнопок на CSS',
    },
    antigravityAdapter,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  const ctx1 = (t1.hookSpecificOutput as { additionalContext?: string } | undefined)?.additionalContext ?? '';
  assert.ok(ctx1.includes('frontend-design'));
  assert.ok(!ctx1.includes('Сделай красивый интерфейс'), 'Must not duplicate raw user prompt in additionalContext');

  const t2 = await handleHookPayload(
    {
      hook_event_name: 'PreInvocation',
      conversation_id: 'agy-conv-1',
      user_prompt: 'Optimize PostgreSQL SQL migration query and indexes',
    },
    antigravityAdapter,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  const ctx2 = (t2.hookSpecificOutput as { additionalContext?: string } | undefined)?.additionalContext ?? '';
  assert.ok(ctx2.includes('postgres-patterns'));
  assert.ok(ctx2.includes('Cancelled from previous turn: frontend-design'));

  const t3 = await handleHookPayload(
    {
      hook_event_name: 'PreInvocation',
      conversation_id: 'agy-conv-1',
      user_prompt: 'Write a technical specification document for this feature',
    },
    antigravityAdapter,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  const ctx3 = (t3.hookSpecificOutput as { additionalContext?: string } | undefined)?.additionalContext ?? '';
  assert.ok(ctx3.includes('Manual-only slash commands'));
  assert.ok(ctx3.includes('/spec'));
  assert.ok(!ctx3.includes('- spec ('));

  const okTool = await handleHookPayload(
    {
      hook_event_name: 'PostToolUse',
      conversation_id: 'agy-conv-1',
      tool_name: 'run_command',
      tool_input: { CommandLine: 'echo done' },
      exit_code: 0,
    },
    antigravityAdapter,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  assert.deepEqual(okTool, {});

  const failTool = await handleHookPayload(
    {
      hook_event_name: 'PostToolUse',
      conversation_id: 'agy-conv-1',
      tool_name: 'run_command',
      tool_input: { CommandLine: 'npm run build' },
      exit_code: 1,
      tool_output: 'error TS2305: Module has no exported member',
    },
    antigravityAdapter,
    { configPath: cfgPath, sessionsDir, homeDir: home },
  );
  const failCtx = (failTool.hookSpecificOutput as { additionalContext?: string } | undefined)?.additionalContext ?? '';
  assert.ok(failCtx.includes('systematic-debugging'));
});
