import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { antigravityAdapter } from './antigravity.js';
import { claudeCodeAdapter, cursorAdapter } from './claude-cursor.js';
import type { AdapterContext, HostAdapter, HostDetectResult, HostId } from './types.js';
import {
  clineAdapter,
  codexAdapter,
  opencodeAdapter,
  rooAdapter,
  vscodeAdapter,
} from './universal-mcp.js';

export const ALL_ADAPTERS: readonly HostAdapter[] = [
  antigravityAdapter,
  claudeCodeAdapter,
  opencodeAdapter,
  codexAdapter,
  cursorAdapter,
  vscodeAdapter,
  clineAdapter,
  rooAdapter,
];

const ADAPTER_MAP = new Map<HostId, HostAdapter>(ALL_ADAPTERS.map((a) => [a.id, a]));

export function listAdapters(): readonly HostAdapter[] {
  return ALL_ADAPTERS;
}

export function isHostId(value: string): value is HostId {
  return ADAPTER_MAP.has(value as HostId);
}

export function getAdapter(hostId: string): HostAdapter {
  const normalized = hostId.trim().toLowerCase();
  const alias: Record<string, HostId> = {
    claude: 'claude-code',
    'claude-code': 'claude-code',
    antigravity: 'antigravity',
    opencode: 'opencode',
    codex: 'codex',
    cursor: 'cursor',
    vscode: 'vscode',
    'vs-code': 'vscode',
    cline: 'cline',
    roo: 'roo',
    'roo-code': 'roo',
  };
  const resolvedId = alias[normalized];
  const adapter = resolvedId ? ADAPTER_MAP.get(resolvedId) : undefined;
  if (!adapter) {
    throw new Error(
      `Unknown host "${hostId}". Supported hosts: ${ALL_ADAPTERS.map((a) => a.id).join(', ')}`,
    );
  }
  return adapter;
}

export function findPackageRoot(startDir?: string): string {
  let dir = resolve(startDir ?? dirname(fileURLToPath(import.meta.url)));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(startDir ?? dirname(fileURLToPath(import.meta.url)), '..', '..');
}

export function buildAdapterContext(options: {
  readonly homeDir?: string;
  readonly packageRoot?: string;
  readonly workspaceDir?: string;
} = {}): AdapterContext {
  const packageRoot = options.packageRoot ? resolve(options.packageRoot) : findPackageRoot();
  const distDir = join(packageRoot, 'dist');
  return {
    homeDir: options.homeDir ? resolve(options.homeDir) : homedir(),
    packageRoot,
    ...(options.workspaceDir ? { workspaceDir: resolve(options.workspaceDir) } : {}),
    distHookPath: join(distDir, 'hook.js'),
    distMcpPath: join(distDir, 'mcp.js'),
    distCliPath: join(distDir, 'cli.js'),
  };
}

export function detectAllHosts(ctx: AdapterContext): readonly HostDetectResult[] {
  return ALL_ADAPTERS.map((adapter) => adapter.detect(ctx));
}
