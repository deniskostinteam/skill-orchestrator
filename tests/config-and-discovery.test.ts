import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  DEFAULT_CONFIG,
  expandEnvValue,
  importOpenCodeProvidersFromObject,
  loadConfigStrict,
  saveConfig,
} from '../src/config/store.js';
import { isChatCapableModelId } from '../src/providers/discovery.js';
import { callLlmJson } from '../src/providers/llm-client.js';

test('Config v1 -> v2 gentle migration preserves external providers and shifts agy default to hint/local', () => {
  const dir = mkdtempSync(join(tmpdir(), 'so-cfg-'));

  const p1 = join(dir, 'v1-default.json');
  writeFileSync(
    p1,
    JSON.stringify({ mode: 'smart_autopilot', activeProvider: 'agy', activeModel: 'gemini-4-hydrogen-low' }),
    'utf8',
  );
  const c1 = loadConfigStrict(p1);
  assert.equal(c1.configVersion, 2);
  assert.equal(c1.mode, 'hint');
  assert.equal(c1.activeProvider, 'local');
  assert.equal(c1.activeModel, 'bm25f');

  const p2 = join(dir, 'v1-custom.json');
  writeFileSync(
    p2,
    JSON.stringify({
      mode: 'smart_autopilot',
      activeProvider: 'my-openai',
      activeModel: 'gpt-4o-mini',
      providers: {
        'my-openai': { kind: 'openai', apiKey: '${OPENAI_API_KEY}' },
      },
    }),
    'utf8',
  );
  const c2 = loadConfigStrict(p2);
  assert.equal(c2.configVersion, 2);
  assert.equal(c2.mode, 'rewrite');
  assert.equal(c2.rewritePolicy, 'smart');
  assert.equal(c2.activeProvider, 'my-openai');
});

test('Corrupt config JSON throws on loadConfigStrict and refuses saveConfig overwrite', () => {
  const dir = mkdtempSync(join(tmpdir(), 'so-corrupt-'));
  const cfgPath = join(dir, 'config.json');
  writeFileSync(cfgPath, '{not valid json', 'utf8');

  assert.throws(() => loadConfigStrict(cfgPath), /Corrupt config JSON/i);
  assert.throws(() => saveConfig({ ...DEFAULT_CONFIG }, cfgPath), /Refusing to overwrite corrupt config/i);
});

test('OpenCode import preserves activeProvider unless activateFirst=true, and expands env vars', () => {
  const dir = mkdtempSync(join(tmpdir(), 'so-oc-'));
  const cfgPath = join(dir, 'config.json');
  saveConfig({ ...DEFAULT_CONFIG }, cfgPath);

  const imported = importOpenCodeProvidersFromObject(
    {
      provider: {
        gateway: {
          npm: '@ai-sdk/openai-compatible',
          name: 'My Gateway',
          options: { baseURL: 'https://gw.example.com/v1', apiKey: '${GW_KEY}' },
          models: { 'model-fast': { name: 'Fast Model' } },
        },
      },
    },
    { configPath: cfgPath, activateFirst: false },
  );
  assert.deepEqual(imported.importedIds, ['gateway']);

  const after = loadConfigStrict(cfgPath);
  assert.equal(after.activeProvider, 'local');
  assert.equal(after.providers.gateway?.baseURL, 'https://gw.example.com/v1');
  assert.equal(expandEnvValue('${GW_KEY}', { GW_KEY: 'secret-val' }), 'secret-val');
});

test('LLM client omits temperature and retries without response_format on HTTP 400; model filter drops embeddings', async () => {
  assert.equal(isChatCapableModelId('gpt-4o-mini'), true);
  assert.equal(isChatCapableModelId('text-embedding-3-small'), false);
  assert.equal(isChatCapableModelId('whisper-1'), false);

  const seenBodies: Record<string, unknown>[] = [];
  const mockFetch: typeof fetch = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    seenBodies.push(parsed);
    if (seenBodies.length === 1) {
      return new Response('{"error":"response_format not supported"}', { status: 400 });
    }
    return new Response(
      JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const out = await callLlmJson<{ ok: boolean }>({
    provider: {
      id: 'custom',
      kind: 'openai-compatible',
      name: 'Custom',
      baseURL: 'https://api.example.com/v1',
      apiKey: 'sk-test-1234',
      declaredModels: [],
    },
    model: 'o3-mini',
    systemPrompt: 'sys',
    userPrompt: 'usr',
    timeoutMs: 3000,
    fetchImpl: mockFetch,
  });

  assert.equal(out.ok, true);
  assert.equal(seenBodies.length, 2);
  assert.equal('temperature' in seenBodies[0]!, false);
  assert.equal('response_format' in seenBodies[0]!, true);
  assert.equal('response_format' in seenBodies[1]!, false);
});
