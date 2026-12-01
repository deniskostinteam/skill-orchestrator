import assert from 'node:assert/strict';
import test from 'node:test';
import { handleMcpRequest } from '../src/mcp/server.js';

test('MCP JSON-RPC 2.0 server responds to initialize, tools/list, and tool calls', async () => {
  process.env.SKILL_ORCHESTRATOR_DISABLE_LLM = '1';

  const init = (await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' })) as {
    result?: { serverInfo?: { name?: string } };
  };
  assert.equal(init?.result?.serverInfo?.name, 'skill-orchestrator');

  const list = (await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' })) as {
    result?: { tools?: { name: string }[] };
  };
  const names = (list?.result?.tools ?? []).map((t) => t.name);
  assert.deepEqual(names, [
    'orchestrate_prompt',
    'orchestrate_reaction',
    'open_web_ui',
    'search_all_skills',
    'orchestrator_status',
  ]);

  const agyList = (await handleMcpRequest({ jsonrpc: '2.0', id: 20, method: 'tools/list' }, { host: 'antigravity' })) as {
    result?: { tools?: { name: string }[] };
  };
  assert.deepEqual(
    (agyList?.result?.tools ?? []).map((t) => t.name),
    ['open_web_ui', 'search_all_skills', 'orchestrator_status'],
  );

  const call = (await handleMcpRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'orchestrate_prompt',
      arguments: {
        prompt: 'подготовь презентацию и таблицу в excel',
        attachments: ['budget.xlsx'],
        conversationId: `mcp-test-${Date.now()}`,
      },
    },
  })) as { result?: { content?: { text?: string }[] } };

  const text = call?.result?.content?.[0]?.text ?? '';
  assert.ok(text.includes('[Skill Orchestrator'));
  assert.ok(text.includes('подготовь презентацию и таблицу в excel'));

  const status = (await handleMcpRequest({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'orchestrator_status', arguments: {} },
  })) as { result?: { content?: { text?: string }[] } };
  assert.ok((status?.result?.content?.[0]?.text ?? '').includes('indexedSkills'));
});
