import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  DEFAULT_CONFIG,
  detectProviderKind,
  expandEnvValue,
  importOpenCodeProviders,
  loadConfig,
  resolveProvider,
  saveConfig,
} from '../src/config/store.js';
import { discoverModels, isChatCapableModelId } from '../src/providers/discovery.js';

test('config store saves with 0600 permissions and supports OpenCode custom provider format', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-cfg-'));
  try {
    const cfgPath = join(dir, 'config.json');
    const opencodeSrc = join(dir, 'opencode.json');

    writeFileSync(
      opencodeSrc,
      JSON.stringify({
        $schema: 'https://opencode.ai/config.json',
        provider: {
          customgw: {
            npm: '@ai-sdk/openai-compatible',
            name: 'Custom Gateway',
            options: {
              baseURL: 'https://gateway.example.invalid/v1',
              apiKey: '${FAKE_GW_KEY}',
            },
            models: {
              'claude-sonnet-5': { name: 'Claude Sonnet 5' },
              'gpt-6-sol': { name: 'GPT-6 Sol' },
            },
          },
        },
      }),
      'utf8',
    );

    const imported = importOpenCodeProviders(opencodeSrc, cfgPath);
    assert.deepEqual(imported.importedIds, ['customgw']);

    const modeBits = statSync(cfgPath).mode & 0o777;
    assert.equal(modeBits, 0o600);

    const loaded = loadConfig(cfgPath);
    const resolved = resolveProvider(loaded, 'customgw', { FAKE_GW_KEY: 'sk-test-fake-0000' });
    assert.equal(resolved.kind, 'openai-compatible');
    assert.equal(resolved.baseURL, 'https://gateway.example.invalid/v1');
    assert.equal(resolved.apiKey, 'sk-test-fake-0000');
    assert.equal(resolved.declaredModels.length, 2);
    assert.equal(resolved.declaredModels[0]?.id, 'claude-sonnet-5');

    const saved = saveConfig({ ...DEFAULT_CONFIG, mode: 'confirm_always' }, cfgPath);
    assert.equal(loadConfig(saved).mode, 'confirm_always');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('detectProviderKind and env expansion work across major key prefixes', () => {
  assert.equal(detectProviderKind('AIzaSyFakeKey123'), 'gemini');
  assert.equal(detectProviderKind('sk-or-v1-fake'), 'openrouter');
  assert.equal(detectProviderKind('sk-ant-api03-fake'), 'anthropic');
  assert.equal(detectProviderKind('gsk_fake'), 'groq');
  assert.equal(detectProviderKind('sk-fake-openai'), 'openai');
  assert.equal(detectProviderKind('sk-fake', 'https://custom.invalid/v1'), 'openai-compatible');
  assert.equal(expandEnvValue('${MY_KEY}', { MY_KEY: 'sk-test-fake-1111' }), 'sk-test-fake-1111');
});

test('model discovery filters non-chat models and gracefully falls back to declared OpenCode models when /models 404s', async () => {
  assert.equal(isChatCapableModelId('gpt-4o-mini'), true);
  assert.equal(isChatCapableModelId('text-embedding-3-small'), false);
  assert.equal(isChatCapableModelId('whisper-1'), false);

  const mockOpenAiFetch = (async () =>
    new Response(
      JSON.stringify({
        data: [
          { id: 'gpt-4o-mini' },
          { id: 'text-embedding-3-large' },
          { id: 'gpt-4.1' },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  const okRes = await discoverModels({
    kind: 'openai',
    apiKey: 'sk-test-fake-0000',
    fetchImpl: mockOpenAiFetch,
  });
  assert.equal(okRes.models.length, 2);
  assert.equal(okRes.models[0]?.id, 'gpt-4o-mini');
  assert.equal(okRes.models[0]?.recommended, true);

  const mock404Fetch = (async () => new Response('Not found', { status: 404 })) as typeof fetch;
  const fallbackRes = await discoverModels({
    providerId: 'customgw',
    kind: 'openai-compatible',
    baseURL: 'https://gateway.example.invalid/v1',
    apiKey: 'sk-test-fake-0000',
    declaredModels: [
      { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', providerId: 'customgw', source: 'config', recommended: true },
      { id: 'gpt-6-sol', name: 'GPT-6 Sol', providerId: 'customgw', source: 'config', recommended: false },
    ],
    fetchImpl: mock404Fetch,
  });
  assert.equal(fallbackRes.models.length, 2);
  assert.ok(fallbackRes.warning?.includes('declared in config'));
});
