import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type {
  DiscoveredModel,
  OpenCodeProviderConfig,
  OrchestratorConfig,
  OrchestratorMode,
  ProviderKind,
  ResolvedProvider,
  StandardProviderConfig,
} from './types.js';

export const DEFAULT_CONFIG_DIR = join(homedir(), '.config', 'skill-orchestrator');
export const DEFAULT_CONFIG_PATH = join(DEFAULT_CONFIG_DIR, 'config.json');
export const DEFAULT_CACHE_DIR = join(homedir(), '.cache', 'skill-orchestrator');
export const DEFAULT_INDEX_PATH = join(DEFAULT_CACHE_DIR, 'skill-index.json');

export const DEFAULT_CONFIG: OrchestratorConfig = {
  mode: 'smart_autopilot',
  activeProvider: 'agy',
  activeModel: 'gemini-4-hydrogen-low',
  stopGate: true,
  reactiveLlm: true,
  timeoutMs: 14000,
  showUserCard: true,
  uiBindHost: 'auto',
  providers: {},
  provider: {},
};

const VALID_MODES: ReadonlySet<string> = new Set([
  'full_autopilot',
  'smart_autopilot',
  'confirm_always',
]);

export function isValidMode(value: string): value is OrchestratorMode {
  return VALID_MODES.has(value);
}

export function expandEnvValue(raw: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (!raw) {
    return undefined;
  }
  const trimmed = raw.trim();
  const singleVar = trimmed.match(/^\$\{([A-Z0-9_]+)\}$/i);
  if (singleVar?.[1]) {
    return env[singleVar[1]]?.trim() || undefined;
  }
  return trimmed.replace(/\$\{([A-Z0-9_]+)\}/gi, (_m, varName: string) => env[varName] ?? '');
}

export function maskSecret(secret: string | undefined): string {
  if (!secret) {
    return '(not set)';
  }
  if (secret.length <= 8) {
    return '***';
  }
  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}

export function getConfigPath(customPath?: string): string {
  return customPath || process.env.SKILL_ORCHESTRATOR_CONFIG || DEFAULT_CONFIG_PATH;
}

export function loadConfig(customPath?: string): OrchestratorConfig {
  const filePath = getConfigPath(customPath);
  if (!existsSync(filePath)) {
    return { ...DEFAULT_CONFIG };
  }
  try {
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<OrchestratorConfig>;
    return mergeConfig(DEFAULT_CONFIG, parsed);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function mergeConfig(
  base: OrchestratorConfig,
  patch: Partial<OrchestratorConfig>,
): OrchestratorConfig {
  const mode = patch.mode && isValidMode(patch.mode) ? patch.mode : base.mode;
  return {
    ...base,
    ...patch,
    mode,
    providers: {
      ...base.providers,
      ...(patch.providers ?? {}),
    },
    provider: {
      ...(base.provider ?? {}),
      ...(patch.provider ?? {}),
    },
  };
}

export function saveConfig(config: OrchestratorConfig, customPath?: string): string {
  const filePath = getConfigPath(customPath);
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const serialized = `${JSON.stringify(config, null, 2)}\n`;
  writeFileSync(filePath, serialized, { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(filePath, 0o600);
  } catch {
    // Windows filesystems may ignore POSIX chmod
  }
  return filePath;
}

export function ensureUiAccessToken(customPath?: string, rotate = false): string {
  const current = loadConfig(customPath);
  if (!rotate && current.uiAccessToken && current.uiAccessToken.trim().length >= 24) {
    return current.uiAccessToken.trim();
  }
  const token = randomBytes(24).toString('base64url');
  saveConfig({ ...current, uiAccessToken: token }, customPath);
  return token;
}

export function detectProviderKind(apiKey?: string, baseURL?: string, npmPkg?: string): ProviderKind {
  const key = (apiKey ?? '').trim();
  const url = (baseURL ?? '').toLowerCase();
  const pkg = (npmPkg ?? '').toLowerCase();

  if (pkg.includes('anthropic')) return 'anthropic';
  if (pkg.includes('google') || pkg.includes('gemini')) return 'gemini';
  if (pkg.includes('openai-compatible')) return 'openai-compatible';

  if (url.includes('generativelanguage.googleapis.com')) return 'gemini';
  if (url.includes('openrouter.ai')) return 'openrouter';
  if (url.includes('api.anthropic.com')) return 'anthropic';
  if (url.includes('api.groq.com')) return 'groq';
  if (url.includes('api.deepseek.com')) return 'deepseek';
  if (url.includes('11434') || url.includes('ollama')) return 'ollama';
  if (url.includes('api.openai.com')) return 'openai';
  if (url.length > 0) return 'openai-compatible';

  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('sk-')) return 'openai';

  return 'openai-compatible';
}

export function defaultBaseUrlForKind(kind: ProviderKind): string | undefined {
  switch (kind) {
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta';
    case 'openrouter':
      return 'https://openrouter.ai/api/v1';
    case 'openai':
      return 'https://api.openai.com/v1';
    case 'anthropic':
      return 'https://api.anthropic.com/v1';
    case 'groq':
      return 'https://api.groq.com/openai/v1';
    case 'deepseek':
      return 'https://api.deepseek.com/v1';
    case 'ollama':
      return 'http://localhost:11434/v1';
    default:
      return undefined;
  }
}

export function isRecommendedFastModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes('hydrogen-low') ||
    lower.includes('flash') ||
    lower.includes('mini') ||
    lower.includes('haiku') ||
    lower.includes('sonnet') ||
    lower.includes('nano') ||
    lower.includes('-low') ||
    lower.includes('fast')
  );
}

function mapDeclaredModels(
  providerId: string,
  models?: Readonly<Record<string, { readonly name?: string }>>,
): readonly DiscoveredModel[] {
  if (!models) {
    return [];
  }
  return Object.entries(models).map(([id, entry]) => ({
    id,
    name: entry?.name || id,
    providerId,
    source: 'config' as const,
    recommended: isRecommendedFastModel(id),
  }));
}

export function resolveProvider(
  config: OrchestratorConfig,
  providerId?: string,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedProvider {
  const targetId = providerId || config.activeProvider || 'agy';

  const openCodeEntry: OpenCodeProviderConfig | undefined = config.provider?.[targetId];
  if (openCodeEntry) {
    const apiKey = expandEnvValue(openCodeEntry.options?.apiKey, env);
    const baseURL = openCodeEntry.options?.baseURL?.replace(/\/+$/, '');
    const kind = detectProviderKind(apiKey, baseURL, openCodeEntry.npm);
    return {
      id: targetId,
      kind,
      name: openCodeEntry.name || targetId,
      apiKey,
      baseURL: baseURL || defaultBaseUrlForKind(kind),
      headers: openCodeEntry.options?.headers,
      declaredModels: mapDeclaredModels(targetId, openCodeEntry.models),
    };
  }

  const stdEntry: StandardProviderConfig | undefined = config.providers?.[targetId];
  if (stdEntry) {
    const apiKey = expandEnvValue(stdEntry.apiKey, env);
    const baseURL = stdEntry.baseURL?.replace(/\/+$/, '') || defaultBaseUrlForKind(stdEntry.kind);
    return {
      id: targetId,
      kind: stdEntry.kind,
      name: stdEntry.name || targetId,
      apiKey,
      baseURL,
      headers: stdEntry.headers,
      declaredModels: mapDeclaredModels(targetId, stdEntry.models),
    };
  }

  if (targetId === 'agy') {
    return {
      id: 'agy',
      kind: 'agy',
      name: 'Antigravity CLI (Zero-Key)',
      declaredModels: [],
      agyBinary: config.agyBinary || findAgyBinary(),
    };
  }

  const envMap: Readonly<Record<string, { kind: ProviderKind; envKey: string; label: string }>> = {
    gemini: { kind: 'gemini', envKey: 'GEMINI_API_KEY', label: 'Google Gemini API' },
    openrouter: { kind: 'openrouter', envKey: 'OPENROUTER_API_KEY', label: 'OpenRouter' },
    openai: { kind: 'openai', envKey: 'OPENAI_API_KEY', label: 'OpenAI' },
    anthropic: { kind: 'anthropic', envKey: 'ANTHROPIC_API_KEY', label: 'Anthropic' },
    groq: { kind: 'groq', envKey: 'GROQ_API_KEY', label: 'Groq' },
    deepseek: { kind: 'deepseek', envKey: 'DEEPSEEK_API_KEY', label: 'DeepSeek' },
    ollama: { kind: 'ollama', envKey: 'OLLAMA_API_KEY', label: 'Ollama Local' },
  };
  const builtin = envMap[targetId];
  if (builtin) {
    return {
      id: targetId,
      kind: builtin.kind,
      name: builtin.label,
      apiKey: env[builtin.envKey]?.trim() || undefined,
      baseURL: defaultBaseUrlForKind(builtin.kind),
      declaredModels: [],
    };
  }

  return {
    id: 'agy',
    kind: 'agy',
    name: 'Antigravity CLI (Zero-Key)',
    declaredModels: [],
    agyBinary: config.agyBinary || findAgyBinary(),
  };
}

export function listConfiguredProviderIds(config: OrchestratorConfig): readonly string[] {
  const ids = new Set<string>(['agy']);
  for (const key of Object.keys(config.providers ?? {})) {
    ids.add(key);
  }
  for (const key of Object.keys(config.provider ?? {})) {
    ids.add(key);
  }
  return Array.from(ids);
}

export function findAgyBinary(): string | undefined {
  const candidates = [
    join(homedir(), '.local', 'bin', 'agy'),
    '/usr/local/bin/agy',
    '/usr/bin/agy',
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export function importOpenCodeProviders(
  sourceFilePath: string,
  targetConfigPath?: string,
): { readonly importedIds: readonly string[]; readonly configPath: string } {
  const raw = readFileSync(sourceFilePath, 'utf8');
  const parsed = JSON.parse(raw) as { readonly provider?: Readonly<Record<string, OpenCodeProviderConfig>> };
  if (!parsed.provider || typeof parsed.provider !== 'object') {
    throw new Error(`No "provider" section found in ${sourceFilePath}`);
  }
  const current = loadConfig(targetConfigPath);
  const importedIds = Object.keys(parsed.provider);
  const updated = mergeConfig(current, {
    provider: {
      ...(current.provider ?? {}),
      ...parsed.provider,
    },
  });
  const savedTo = saveConfig(updated, targetConfigPath);
  return { importedIds, configPath: savedTo };
}
