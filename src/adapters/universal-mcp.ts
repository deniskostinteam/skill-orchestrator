import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export type SupportedHost =
  | 'antigravity'
  | 'claude-code'
  | 'cursor'
  | 'opencode'
  | 'vscode'
  | 'cline'
  | 'roo'
  | 'codex';

export interface DetectedHost {
  readonly host: SupportedHost;
  readonly label: string;
  readonly mode: 'native-hooks' | 'mcp-and-rules';
  readonly detected: boolean;
  readonly markerPath: string;
}

export function detectInstalledHosts(homeDir = homedir()): readonly DetectedHost[] {
  const specs: readonly {
    readonly host: SupportedHost;
    readonly label: string;
    readonly mode: 'native-hooks' | 'mcp-and-rules';
    readonly marker: string;
  }[] = [
    { host: 'antigravity', label: 'Antigravity (App / CLI / IDE)', mode: 'native-hooks', marker: join(homeDir, '.gemini', 'config') },
    { host: 'claude-code', label: 'Claude Code', mode: 'native-hooks', marker: join(homeDir, '.claude') },
    { host: 'cursor', label: 'Cursor', mode: 'native-hooks', marker: join(homeDir, '.cursor') },
    { host: 'opencode', label: 'OpenCode', mode: 'mcp-and-rules', marker: join(homeDir, '.config', 'opencode') },
    { host: 'vscode', label: 'VS Code (Copilot / MCP)', mode: 'mcp-and-rules', marker: join(homeDir, '.vscode') },
    { host: 'cline', label: 'Cline', mode: 'mcp-and-rules', marker: join(homeDir, '.cline') },
    { host: 'roo', label: 'Roo Code', mode: 'mcp-and-rules', marker: join(homeDir, '.roo') },
    { host: 'codex', label: 'Codex CLI', mode: 'mcp-and-rules', marker: join(homeDir, '.codex') },
  ];

  return specs.map((s) => ({
    host: s.host,
    label: s.label,
    mode: s.mode,
    detected: existsSync(s.marker),
    markerPath: s.marker,
  }));
}

export function buildUniversalRuleSnippet(): string {
  return `<!-- skill-orchestrator:start -->
## Skill Orchestrator Protocol (MCP)

Before starting any non-trivial user request, call the MCP tool \`orchestrate_prompt\` with the user's raw message and any attached file paths.
1. Read the returned \`selectedSkills\` (\`SKILL.md\` files) and follow the rewritten technical brief alongside the user's original words.
2. Respect the returned \`mode\` (\`full_autopilot\`, \`smart_autopilot\`, or \`confirm_always\`).
3. Whenever a command fails, outputs a stacktrace, or surfaces a new file type (.xlsx, .sql, .tsx, .pdf, screenshots), call \`orchestrate_reaction\` to dynamically attach matching skills/plugins.
<!-- skill-orchestrator:end -->
`;
}

export function installUniversalMcpHost(options: {
  readonly host: 'opencode' | 'vscode' | 'cline' | 'roo' | 'codex';
  readonly mcpScriptPath: string;
  readonly homeDir?: string;
  readonly workspaceDir?: string;
}): { readonly configFiles: readonly string[]; readonly ruleFile: string } {
  const home = options.homeDir || homedir();
  const absMcp = resolve(options.mcpScriptPath);
  const configFiles: string[] = [];

  if (options.host === 'opencode') {
    const ocPath = join(home, '.config', 'opencode', 'opencode.json');
    const current = readJsonOrEmpty(ocPath);
    const mcp = (current.mcp as Record<string, unknown> | undefined) ?? {};
    mcp['skill-orchestrator'] = {
      type: 'local',
      command: ['node', absMcp],
      enabled: true,
    };
    writeJsonFile(ocPath, { ...current, mcp });
    configFiles.push(ocPath);

    const ruleFile = join(home, '.config', 'opencode', 'AGENTS.md');
    appendRuleBlock(ruleFile, buildUniversalRuleSnippet());
    return { configFiles, ruleFile };
  }

  if (options.host === 'vscode') {
    const baseDir = options.workspaceDir || process.cwd();
    const mcpPath = join(baseDir, '.vscode', 'mcp.json');
    const current = readJsonOrEmpty(mcpPath);
    const servers = (current.servers as Record<string, unknown> | undefined) ?? {};
    servers['skill-orchestrator'] = {
      type: 'stdio',
      command: 'node',
      args: [absMcp],
    };
    writeJsonFile(mcpPath, { ...current, servers });
    configFiles.push(mcpPath);

    const ruleFile = join(baseDir, '.github', 'copilot-instructions.md');
    appendRuleBlock(ruleFile, buildUniversalRuleSnippet());
    return { configFiles, ruleFile };
  }

  if (options.host === 'cline' || options.host === 'roo') {
    const dirName = options.host === 'cline' ? '.cline' : '.roo';
    const mcpPath = join(home, dirName, 'mcp_settings.json');
    const current = readJsonOrEmpty(mcpPath);
    const mcpServers = (current.mcpServers as Record<string, unknown> | undefined) ?? {};
    mcpServers['skill-orchestrator'] = {
      command: 'node',
      args: [absMcp],
    };
    writeJsonFile(mcpPath, { ...current, mcpServers });
    configFiles.push(mcpPath);

    const ruleFile = join(home, dirName, 'rules', 'skill-orchestrator.md');
    appendRuleBlock(ruleFile, buildUniversalRuleSnippet());
    return { configFiles, ruleFile };
  }

  const codexMcpPath = join(home, '.codex', 'skill-orchestrator-mcp.json');
  writeJsonFile(codexMcpPath, {
    mcpServers: {
      'skill-orchestrator': {
        command: 'node',
        args: [absMcp],
      },
    },
  });
  configFiles.push(codexMcpPath);
  const ruleFile = join(home, '.codex', 'AGENTS.md');
  appendRuleBlock(ruleFile, buildUniversalRuleSnippet());
  return { configFiles, ruleFile };
}

function readJsonOrEmpty(filePath: string): Record<string, unknown> {
  if (!existsSync(filePath)) return {};
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function writeJsonFile(filePath: string, data: Record<string, unknown>): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function appendRuleBlock(filePath: string, block: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const existing = existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
  if (existing.includes('<!-- skill-orchestrator:start -->')) {
    const replaced = existing.replace(
      /<!-- skill-orchestrator:start -->[\s\S]*?<!-- skill-orchestrator:end -->\s*/m,
      block,
    );
    writeFileSync(filePath, replaced, 'utf8');
    return;
  }
  const sep = existing.length > 0 && !existing.endsWith('\n') ? '\n\n' : existing.length > 0 ? '\n' : '';
  writeFileSync(filePath, `${existing}${sep}${block}`, 'utf8');
}
