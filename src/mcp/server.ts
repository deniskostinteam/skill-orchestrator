import { createInterface } from 'node:readline';
import { loadConfig, resolveProvider } from '../config/store.js';
import { matchCandidates } from '../core/matcher.js';
import { analyzeOutputReactively, formatReactiveInjection, recordSuggested } from '../core/reactive.js';
import { formatSystemInstruction, orchestratePrompt } from '../core/rewriter.js';
import { loadOrBuildSkillIndex } from '../indexer/scanner.js';
import { writeOut } from '../utils/io.js';

interface JsonRpcRequest {
  readonly jsonrpc?: string;
  readonly id?: string | number | null;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: 'orchestrate_prompt',
    description:
      'Rewrites a raw user request into a structured technical brief (keeping the original intact) and selects the best matching skills, MCP plugins, and subagents across all installed host directories.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Raw user prompt to analyze and rewrite.' },
        attachments: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of attached file names/paths (e.g., mockup.png, report.xlsx).',
        },
        cwd: { type: 'string', description: 'Optional active workspace path.' },
        conversationId: { type: 'string', description: 'Optional conversation ID for deduplication.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'orchestrate_reaction',
    description:
      'Analyzes a tool output, stacktrace, or newly opened file to dynamically suggest additional skills, plugins, or subagents mid-task without repeating earlier suggestions.',
    inputSchema: {
      type: 'object',
      properties: {
        toolOutput: { type: 'string', description: 'Recent output or error text from a command/tool.' },
        conversationId: { type: 'string', description: 'Conversation ID for session deduplication.' },
      },
      required: ['toolOutput'],
    },
  },
  {
    name: 'search_all_skills',
    description:
      'Searches the full local index of all installed skills, plugins, and subagents (including those hidden by context budget limits) using RU/EN synonyms and BM25.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query in Russian or English.' },
        limit: { type: 'number', description: 'Maximum results to return (default 8).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'orchestrator_status',
    description: 'Returns active mode, configured LLM provider/model, and indexed skill/plugin counts.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

export async function handleMcpRequest(req: JsonRpcRequest): Promise<Record<string, unknown> | null> {
  const id = req.id;
  const method = req.method || '';

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'skill-orchestrator', version: '1.0.0' },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }

  if (method === 'tools/call') {
    const params = req.params ?? {};
    const toolName = String(params.name ?? '');
    const args = (params.arguments as Record<string, unknown> | undefined) ?? {};
    const config = loadConfig();

    try {
      if (toolName === 'orchestrate_prompt') {
        const prompt = String(args.prompt ?? '');
        const attachments = Array.isArray(args.attachments) ? args.attachments.map(String) : [];
        const workspaces = args.cwd ? [String(args.cwd)] : [];
        const convId = String(args.conversationId ?? 'mcp-default');
        const index = loadOrBuildSkillIndex({ workspacePaths: workspaces });

        const result = await orchestratePrompt({
          prompt,
          attachments,
          workspacePaths: workspaces,
          config,
          index,
          disableLlm: process.env.SKILL_ORCHESTRATOR_DISABLE_LLM === '1',
        });

        recordSuggested(
          convId,
          result.selectedSkills.map((s) => s.name),
          result.selectedPluginsMcp.map((p) => p.name),
        );

        const formatted = formatSystemInstruction(prompt, result, config);
        return okTool(id, formatted, result);
      }

      if (toolName === 'orchestrate_reaction') {
        const toolOutput = String(args.toolOutput ?? '');
        const convId = String(args.conversationId ?? 'mcp-default');
        const index = loadOrBuildSkillIndex();
        const reactive = analyzeOutputReactively(toolOutput, convId, index);
        const text = reactive.triggered
          ? formatReactiveInjection(reactive)
          : 'No new skill/plugin transitions triggered for this output.';
        return okTool(id, text, reactive);
      }

      if (toolName === 'search_all_skills') {
        const query = String(args.query ?? '');
        const limit = typeof args.limit === 'number' ? Math.max(1, Math.min(25, args.limit)) : 8;
        const index = loadOrBuildSkillIndex();
        const matches = matchCandidates(query, index, { maxSkills: limit, maxPlugins: 4, maxSubagents: 4 });
        const summary = matches.skills
          .map((m, idx) => `${idx + 1}. ${m.item.name} (${m.item.source}, score=${m.score}) — ${m.item.path}\n   ${m.item.description.slice(0, 140)}`)
          .join('\n');
        return okTool(id, summary || 'No matching skills found.', matches);
      }

      if (toolName === 'orchestrator_status') {
        const index = loadOrBuildSkillIndex();
        const provider = resolveProvider(config);
        const info = {
          mode: config.mode,
          activeProvider: provider.id,
          providerKind: provider.kind,
          activeModel: config.activeModel,
          stopGate: config.stopGate,
          indexedSkills: index.skills.length,
          indexedPlugins: index.plugins.length,
          indexedSubagents: index.subagents.length,
        };
        return okTool(id, JSON.stringify(info, null, 2), info);
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
        },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

function okTool(id: string | number | null | undefined, text: string, structured?: unknown): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text }],
      ...(structured !== undefined ? { structuredContent: structured } : {}),
    },
  };
}

export function startMcpStdioServer(): void {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    void (async () => {
      try {
        const req = JSON.parse(trimmed) as JsonRpcRequest;
        const resp = await handleMcpRequest(req);
        if (resp) {
          writeOut(JSON.stringify(resp));
        }
      } catch (err) {
        writeOut(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' },
          }),
        );
      }
    })();
  });
}

if (process.argv[1] && (process.argv[1].endsWith('mcp.js') || process.argv[1].endsWith('server.ts'))) {
  startMcpStdioServer();
}
