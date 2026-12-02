import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_CONFIG } from '../src/config/store.js';
import { buildSkillIndex } from '../src/indexer/scanner.js';
import { handleMcpRequest, MCP_TOOLS } from '../src/mcp/server.js';

test('MCP M1: strictly silent (returns null) on all notifications and id-less messages', () => {
  assert.equal(handleMcpRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal(handleMcpRequest({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } }), null);
  assert.equal(handleMcpRequest({ jsonrpc: '2.0', id: 99, method: 'notifications/progress' }), null);
});

test('MCP M2: negotiates protocolVersion dynamically', () => {
  const r1 = handleMcpRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05' },
  });
  assert.equal((r1?.result as { protocolVersion: string }).protocolVersion, '2024-11-05');

  const r2 = handleMcpRequest({
    jsonrpc: '2.0',
    id: 2,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26' },
  });
  assert.equal((r2?.result as { protocolVersion: string }).protocolVersion, '2025-03-26');

  const r3 = handleMcpRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'initialize',
    params: { protocolVersion: '1999-01-01' },
  });
  assert.equal((r3?.result as { protocolVersion: string }).protocolVersion, '2025-03-26');
});

test('MCP M3-M5: read-only annotations, no open_web_ui, no structuredContent, 40 KB cap on get_skill', () => {
  const listResp = handleMcpRequest({ jsonrpc: '2.0', id: 10, method: 'tools/list' });
  const tools = (listResp?.result as { tools: typeof MCP_TOOLS }).tools;
  assert.ok(tools.length === 4);
  assert.ok(!tools.some((t) => (t.name as string) === 'open_web_ui'));
  for (const t of tools) {
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.annotations.destructiveHint, false);
  }

  const root = mkdtempSync(join(tmpdir(), 'so-mcp-'));
  const skillsDir = join(root, 'skills');
  mkdirSync(join(skillsDir, 'huge-skill'), { recursive: true });
  writeFileSync(
    join(skillsDir, 'huge-skill', 'SKILL.md'),
    `---\nname: huge-skill\ndescription: Large reference skill for postgres tuning and sql queries.\n---\n${'X'.repeat(55_000)}`,
    'utf8',
  );

  const index = buildSkillIndex({
    homeDir: root,
    extraSkillDirs: [{ dir: skillsDir, source: 'test', host: 'test', priority: 80 }],
  });

  const searchResp = handleMcpRequest(
    {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'search_skills', arguments: { query: 'postgres sql tuning' } },
    },
    { indexOverride: index, configOverride: DEFAULT_CONFIG },
  );
  const searchResult = searchResp?.result as { content: { text: string }[]; structuredContent?: unknown };
  assert.equal(searchResult.structuredContent, undefined);
  assert.ok(searchResult.content[0]?.text.includes('huge-skill'));

  const getResp = handleMcpRequest(
    {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'get_skill', arguments: { name: 'huge-skill' } },
    },
    { indexOverride: index, configOverride: DEFAULT_CONFIG },
  );
  const getText = (getResp?.result as { content: { text: string }[] }).content[0]?.text ?? '';
  assert.ok(getText.includes('[TRUNCATED:'));
  assert.ok(Buffer.byteLength(getText, 'utf8') < 42_000);
});
