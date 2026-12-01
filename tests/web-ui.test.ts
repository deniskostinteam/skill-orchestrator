import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadConfig } from '../src/config/store.js';
import { openBrowserUrl, probeUiHealth } from '../src/ui/launcher.js';
import { startUiServer } from '../src/ui/server.js';

test('Local Web Settings UI enforces CSRF, masks stored API keys, discovers models, and imports OpenCode JSON', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orch-ui-'));
  const cfgPath = join(dir, 'config.json');
  const fakeLogo = join(dir, 'logo.png');
  writeFileSync(fakeLogo, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        data: [{ id: 'gpt-4o-mini' }, { id: 'text-embedding-3-small' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  const ui = await startUiServer({
    port: 0,
    configPath: cfgPath,
    logoPath: fakeLogo,
    fetchImpl: mockFetch,
  });

  try {
    const htmlRes = await fetch(`${ui.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes(ui.csrfToken));
    assert.ok(html.includes('Skill Orchestrator'));

    const logoRes = await fetch(`${ui.url}/assets/logo.png`);
    assert.equal(logoRes.status, 200);
    assert.equal(logoRes.headers.get('content-type'), 'image/png');

    const health = await probeUiHealth(ui.port);
    assert.equal(health?.ok, true);
    assert.equal(health?.service, 'skill-orchestrator-ui');
    assert.equal(health?.port, ui.port);

    assert.throws(() => openBrowserUrl('https://evil.example.com'), /non-localhost/i);

    const unauth = await fetch(`${ui.url}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'full_autopilot' }),
    });
    assert.equal(unauth.status, 403);

    const discRes = await fetch(`${ui.url}/api/discover-models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-orch-token': ui.csrfToken },
      body: JSON.stringify({ kind: 'openai', apiKey: 'sk-test-fake-9999' }),
    });
    assert.equal(discRes.status, 200);
    const discJson = (await discRes.json()) as { models: { id: string }[] };
    assert.deepEqual(discJson.models.map((m) => m.id), ['gpt-4o-mini']);

    const saveRes = await fetch(`${ui.url}/api/provider`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-orch-token': ui.csrfToken },
      body: JSON.stringify({
        id: 'openai',
        kind: 'openai',
        apiKey: 'sk-test-fake-secret-value-1234',
        model: 'gpt-4o-mini',
        setActive: true,
      }),
    });
    assert.equal(saveRes.status, 200);
    assert.equal(statSync(cfgPath).mode & 0o777, 0o600);

    const stateRes = await fetch(`${ui.url}/api/state`);
    const stateText = await stateRes.text();
    assert.ok(!stateText.includes('sk-test-fake-secret-value-1234'));
    const stateJson = JSON.parse(stateText) as {
      config: { activeProvider: string; activeModel: string };
      providers: { id: string; maskedKey: string; hasKey: boolean }[];
    };
    assert.equal(stateJson.config.activeProvider, 'openai');
    assert.equal(stateJson.config.activeModel, 'gpt-4o-mini');
    const openaiEntry = stateJson.providers.find((p) => p.id === 'openai');
    assert.equal(openaiEntry?.hasKey, true);
    assert.ok(openaiEntry?.maskedKey.includes('...'));

    const impRes = await fetch(`${ui.url}/api/import-opencode-json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-orch-token': ui.csrfToken },
      body: JSON.stringify({
        rawJson: JSON.stringify({
          provider: {
            mygw: {
              npm: '@ai-sdk/openai-compatible',
              name: 'My Gateway',
              options: { baseURL: 'https://gw.example.invalid/v1', apiKey: 'sk-test-gw-0000' },
              models: { 'claude-sonnet-5': { name: 'Claude Sonnet 5' } },
            },
          },
        }),
      }),
    });
    assert.equal(impRes.status, 200);
    const loaded = loadConfig(cfgPath);
    assert.equal(loaded.activeProvider, 'mygw');
    assert.equal(loaded.activeModel, 'claude-sonnet-5');
  } finally {
    await ui.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
