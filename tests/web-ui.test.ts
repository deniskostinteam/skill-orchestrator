import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_CONFIG, loadConfigStrict, saveConfig } from '../src/config/store.js';
import {
  isVerifiedDaemonRunning,
  writeUiDaemonRecord,
} from '../src/ui/launcher.js';
import { startUiServer } from '../src/ui/server.js';

test('Web UI end-to-end authenticated workflow: settings, provider CRUD, OpenCode import, trust, test-prompt, daemon health', async () => {
  const root = mkdtempSync(join(tmpdir(), 'so-ui-e2e-'));
  const cfgPath = join(root, 'config.json');
  const daemonPath = join(root, 'ui-daemon.json');
  const wsDir = join(root, 'my-project');
  mkdirSync(wsDir, { recursive: true });
  saveConfig({ ...DEFAULT_CONFIG }, cfgPath);

  const ui = await startUiServer({ host: '127.0.0.1', port: 0, configPath: cfgPath, homeDir: root });
  const baseUrl = `http://127.0.0.1:${ui.port}`;

  try {
    writeUiDaemonRecord(
      {
        pid: process.pid,
        host: ui.host,
        port: ui.port,
        instanceId: ui.instanceId,
        startedAt: new Date().toISOString(),
      },
      daemonPath,
    );
    const verified = await isVerifiedDaemonRunning(daemonPath);
    assert.equal(verified?.instanceId, ui.instanceId);

    const loginUrl = ui.getLoginUrl();
    const ticketMatch = loginUrl.match(/#ticket=([a-f0-9]+)/i);
    assert.ok(ticketMatch?.[1]);

    const authRes = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: ticketMatch[1] }),
    });
    assert.equal(authRes.status, 200);
    const cookie = (authRes.headers.get('set-cookie') ?? '').split(';')[0]!;
    const { csrfToken } = (await authRes.json()) as { csrfToken: string };

    const authHeaders = {
      cookie,
      'x-orch-token': csrfToken,
      'content-type': 'application/json',
    };

    const setRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ mode: 'hint+rerank', language: 'ru' }),
    });
    assert.equal(setRes.status, 200);

    const impRes = await fetch(`${baseUrl}/api/import-opencode`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        payload: {
          provider: {
            partner: {
              name: 'Partner GW',
              options: { baseURL: 'https://partner.example/v1', apiKey: '${PARTNER_KEY}' },
              models: { 'fast-1': { name: 'Fast 1' } },
            },
          },
        },
        activateFirst: false,
      }),
    });
    assert.equal(impRes.status, 200);
    const cfgAfterImport = loadConfigStrict(cfgPath);
    assert.equal(cfgAfterImport.activeProvider, 'local');
    assert.ok(cfgAfterImport.providers.partner);

    const trustRes = await fetch(`${baseUrl}/api/trust-workspace`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ dir: wsDir }),
    });
    assert.equal(trustRes.status, 200);
    assert.equal(loadConfigStrict(cfgPath).trustedWorkspaces.length, 1);

    const testRes = await fetch(`${baseUrl}/api/test-prompt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ prompt: 'ок, давай', disableLlm: true }),
    });
    assert.equal(testRes.status, 200);
    const testData = (await testRes.json()) as { intentCategory: string; usedLlm: boolean };
    assert.equal(testData.intentCategory, 'trivial');
    assert.equal(testData.usedLlm, false);

    const stateRes = await fetch(`${baseUrl}/api/state`, { headers: { cookie } });
    const stateText = await stateRes.text();
    assert.ok(!stateText.includes('PARTNER_KEY'));
  } finally {
    await ui.close();
  }
});
