import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { handleAntigravityHook, installAntigravityPlugin, isOpenWebUiPrompt } from '../src/adapters/antigravity.js';
import { DEFAULT_CONFIG } from '../src/config/store.js';
import type { OrchestratorConfig, SkillIndex } from '../src/config/types.js';

const MOCK_INDEX: SkillIndex = {
  version: 1,
  builtAt: new Date().toISOString(),
  skills: [
    {
      id: 'antigravity:global:frontend-design',
      name: 'frontend-design',
      description: 'Create distinctive frontend web interfaces and landing pages.',
      path: '/fake/frontend-design/SKILL.md',
      source: 'antigravity:global',
      host: 'antigravity',
      priority: 85,
      manualOnly: false,
      tags: ['frontend', 'design', 'landing', 'interface'],
      attachmentTriggers: ['image'],
    },
    {
      id: 'plugin:superpowers:systematic-debugging',
      name: 'systematic-debugging',
      description: 'Root-cause debugging when encountering errors or test failures.',
      path: '/fake/systematic-debugging/SKILL.md',
      source: 'plugin:superpowers',
      host: 'antigravity',
      priority: 55,
      manualOnly: false,
      tags: ['debugging', 'error', 'bug', 'test'],
      attachmentTriggers: [],
    },
    {
      id: 'plugin:superpowers:verification-before-completion',
      name: 'verification-before-completion',
      description: 'Run verification commands before claiming work is complete.',
      path: '/fake/verification-before-completion/SKILL.md',
      source: 'plugin:superpowers',
      host: 'antigravity',
      priority: 55,
      manualOnly: false,
      tags: ['verification', 'tests', 'complete'],
      attachmentTriggers: [],
    },
  ],
  plugins: [],
  subagents: [],
};

test('Antigravity PreInvocation handles all 3 modes, reactive transcript errors with deduplication, and one-shot Stop gate', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-hook-'));
  const convId = `test-conv-${Date.now()}`;
  try {
    const confirmCfg: OrchestratorConfig = { ...DEFAULT_CONFIG, mode: 'confirm_always' };
    const resp1 = (await handleAntigravityHook(
      {
        conversationId: convId,
        hookEventName: 'PreInvocation',
        invocationNum: 1,
        lastUserInput: 'сделай красивый лендинг для кофейни',
      },
      { config: confirmCfg, index: MOCK_INDEX, disableLlm: true },
    )) as { injectSteps?: { systemMessage?: { systemMessage?: string; metadata?: { user_markdown?: string } } }[] };

    assert.equal(resp1.injectSteps?.length, 1);
    const sysMsg = resp1.injectSteps?.[0]?.systemMessage?.systemMessage ?? '';
    const card = resp1.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown ?? '';
    assert.ok(sysMsg.includes('сделай красивый лендинг для кофейни'));
    assert.ok(sysMsg.includes('РЕЖИМ confirm_always'));
    assert.ok(sysMsg.includes('frontend-design'));
    assert.ok(card.includes('Skill Orchestrator'));

    const transcript = join(dir, 'transcript.jsonl');
    writeFileSync(
      transcript,
      '{"tool":"write_file","Path":"/tmp/app.ts"}\n{"tool":"run_command","output":"error TS2345: Argument of type string is not assignable"}\n',
      'utf8',
    );

    const reactive1 = (await handleAntigravityHook(
      {
        conversationId: convId,
        hookEventName: 'PreInvocation',
        invocationNum: 2,
        transcriptPath: transcript,
      },
      { config: DEFAULT_CONFIG, index: MOCK_INDEX, disableLlm: true },
    )) as { injectSteps?: { systemMessage?: { systemMessage?: string } }[] };
    assert.equal(reactive1.injectSteps?.length, 1);
    assert.ok(reactive1.injectSteps?.[0]?.systemMessage?.systemMessage?.includes('systematic-debugging'));

    const reactive2 = await handleAntigravityHook(
      {
        conversationId: convId,
        hookEventName: 'PreInvocation',
        invocationNum: 3,
        transcriptPath: transcript,
      },
      { config: DEFAULT_CONFIG, index: MOCK_INDEX, disableLlm: true },
    );
    assert.deepEqual(reactive2, {});

    const stop1 = (await handleAntigravityHook(
      {
        conversationId: convId,
        hookEventName: 'Stop',
        transcriptPath: transcript,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
      },
      { config: DEFAULT_CONFIG, index: MOCK_INDEX },
    )) as { decision?: string; reason?: string };
    assert.equal(stop1.decision, 'continue');
    assert.ok(stop1.reason?.includes('verification-before-completion'));

    const stop2 = await handleAntigravityHook(
      {
        conversationId: convId,
        hookEventName: 'Stop',
        transcriptPath: transcript,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: true,
      },
      { config: DEFAULT_CONFIG, index: MOCK_INDEX },
    );
    assert.deepEqual(stop2, {});

    assert.equal(isOpenWebUiPrompt('Открой панель настроек Skill Orchestrator (Web UI)'), true);
    assert.equal(isOpenWebUiPrompt('/orchestrator-ui'), true);
    assert.equal(isOpenWebUiPrompt('сделай красивый лендинг для кофейни'), false);

    let launchCalls = 0;
    const uiFastResp = (await handleAntigravityHook(
      {
        conversationId: convId,
        hookEventName: 'PreInvocation',
        invocationNum: 1,
        lastUserInput: 'Открой панель настроек Skill Orchestrator (Web UI)',
      },
      {
        config: DEFAULT_CONFIG,
        index: MOCK_INDEX,
        disableLlm: true,
        launchUiImpl: async () => {
          launchCalls += 1;
          return {
            displayUrl: 'http://203.0.113.10:4789',
            browserUrl: 'http://203.0.113.10:4789/?token=secret-demo-token-1234',
            opened: false,
            isRemote: true,
          };
        },
      },
    )) as { injectSteps?: { systemMessage?: { systemMessage?: string; metadata?: { user_markdown?: string } } }[] };
    assert.equal(launchCalls, 1);
    const uiSys = uiFastResp.injectSteps?.[0]?.systemMessage?.systemMessage ?? '';
    const uiCard = uiFastResp.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown ?? '';
    assert.ok(uiSys.includes('http://203.0.113.10:4789'));
    assert.ok(!uiSys.includes('secret-demo-token-1234'));
    assert.ok(uiCard.includes('secret-demo-token-1234'));

    const installed = installAntigravityPlugin({
      hookScriptPath: join(dir, 'hook.js'),
      homeDir: dir,
      uiEndpoint: {
        isRemote: true,
        displayUrl: 'http://203.0.113.10:4789',
        browserUrl: 'http://203.0.113.10:4789/?token=secret-demo-token-1234',
        localUrl: 'http://127.0.0.1:4789',
      },
    });
    assert.equal(installed.files.length, 6);
    assert.ok(existsSync(join(installed.pluginDir, 'plugin.json')));
    assert.ok(existsSync(join(installed.pluginDir, 'hooks.json')));
    assert.ok(existsSync(join(installed.pluginDir, 'mcp_config.json')));
    assert.ok(existsSync(join(installed.pluginDir, 'rules', 'AGENTS.md')));
    assert.ok(existsSync(join(installed.pluginDir, 'skills', 'orchestrator-ui', 'SKILL.md')));
    const readmePath = join(installed.pluginDir, 'README.md');
    assert.ok(existsSync(readmePath));
    assert.equal(statSync(readmePath).mode & 0o777, 0o600);
    const readmeText = readFileSync(readmePath, 'utf8');
    assert.ok(readmeText.includes('http://203.0.113.10:4789/?token=secret-demo-token-1234'));
    assert.ok(readFileSync(join(installed.pluginDir, 'mcp_config.json'), 'utf8').includes('--auto-ui'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
