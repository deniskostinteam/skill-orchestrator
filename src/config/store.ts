import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type {
  DiscoveredModel,
  LegacyOrchestratorMode,
  OpenCodeProviderConfig,
  OrchestratorConfig,
  OrchestratorMode,
  ProviderKind,
  ResolvedProvider,
  RewritePolicy,
  StandardProviderConfig,
  UiLanguage,
} from './types.js';

export const DEFAULT_CONFIG_DIR = join(homedir(), '.config', 'skill-orchestrator');
export const DEFAULT_CONFIG_PATH = join(DEFAULT_CONFIG_DIR, 'config.json');
export const DEFAULT_CACHE_DIR = join(homedir(), '.cache', 'skill-orchestrator');
export const DEFAULT_INDEX_PATH = join(DEFAULT_CACHE_DIR, 'skill-index.json');
export const DEFAULT_LOG_PATH = join(DEFAULT_CACHE_DIR, 'log.jsonl');

export const CANONICAL_PROVIDER_URLS: Readonly<Partial<Record<ProviderKind, string>>> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  openrouter: 'https://openrouter.ai/api/v1',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  deepseek: 'https://api.deepseek.com/v1',
};

export const DEFAULT_CONFIG: OrchestratorConfig = {
  configVersion: 2,
  mode: 'hint',
  rewritePolicy: 'smart',
  language: 'auto',
  activeProvider: 'local',
  activeModel: 'bm25f',
  stopGate: true,
  reactiveOnShellError: true,
  redactSecrets: true,
  rerankTimeoutMs: 3500,
  rewriteTimeoutMs: 8000,
  timeoutMs: 8000,
  showUserCard: true,
  uiIdleTimeoutMinutes: 30,
  trustedWorkspaces: [],
  pinnedSkills: [],
  blockedSkills: [],
  providers: {},
};

const VALID_MODES: ReadonlySet<string> = new Set(['hint', 'hint+rerank', 'rewrite', 'off']);
const LEGACY_MODES: ReadonlySet<string> = new Set(['full_autopilot', 'smart_autopilot', 'confirm_always']);
const VALID_POLICIES: ReadonlySet<string> = new Set(['smart', 'full', 'confirm']);
const VALID_LANGS: ReadonlySet<string> = new Set(['auto', 'ru', 'en']);

export function isValidMode(value: string): value is OrchestratorMode {
  return VALID_MODES.has(value);
}

export function isLegacyMode(value: string): value is LegacyOrchestratorMode {
  return LEGACY_MODES.has(value);
}

export function normalizeModeInput(value: string): {
  readonly mode: OrchestratorMode;
  readonly rewritePolicy?: RewritePolicy;
} | null {
  if (isValidMode(value)) {
    return { mode: value };
  }
  if (value === 'smart_autopilot') return { mode: 'rewrite', rewritePolicy: 'smart' };
  if (value === 'full_autopilot') return { mode: 'rewrite', rewritePolicy: 'full' };
  if (value === 'confirm_always') return { mode: 'rewrite', rewritePolicy: 'confirm' };
  return null;
}

export function canonicalizeWorkspacePath(dirPath: string): string {
  const abs = resolve(dirPath);
  try {
    return realpathSync(abs);
  } catch {
    return abs;
  }
}

export function expandEnvValue(raw: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const singleVar = trimmed.match(/^\$\{([A-Z0-9_]+)\}$/i);
  if (singleVar?.[1]) {
    return env[singleVar[1]]?.trim() || undefined;
  }
  return trimmed.replace(/\$\{([A-Z0-9_]+)\}/gi, (_m, varName: string) => env[varName] ?? '');
}

export function maskSecret(secret: string | undefined): string {
  if (!secret) return '(not set)';
  if (secret.length <= 8) return '***';
  return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
}

export function getConfigPath(customPath?: string): string {
  return customPath || process.env.SKILL_ORCHESTRATOR_CONFIG || DEFAULT_CONFIG_PATH;
}

function convertOpenCodeEntry(entry: OpenCodeProviderConfig): StandardProviderConfig {
  const baseURL = entry.options?.baseURL?.trim().replace(/\/+$/, '');
  const apiKey = entry.options?.apiKey?.trim();
  return {
    kind: detectProviderKind(apiKey, baseURL, entry.npm),
    name: entry.name,
    ...(baseURL ? { baseURL } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(entry.options?.headers ? { headers: entry.options.headers } : {}),
    ...(entry.models ? { models: entry.models } : {}),
  };
}

function validateAndMigrateRawConfig(raw: Record<string, unknown>): OrchestratorConfig {
  const isV1 = raw.configVersion !== 2;
  const providers: Record<string, StandardProviderConfig> = {};

  if (raw.providers && typeof raw.providers === 'object' && !Array.isArray(raw.providers)) {
    for (const [id, entry] of Object.entries(raw.providers as Record<string, StandardProviderConfig>)) {
      if (entry && typeof entry === 'object' && typeof entry.kind === 'string') {
        providers[id] = { ...entry };
      }
    }
  }

  if (raw.provider && typeof raw.provider === 'object' && !Array.isArray(raw.provider)) {
    for (const [id, entry] of Object.entries(raw.provider as Record<string, OpenCodeProviderConfig>)) {
      if (entry && typeof entry === 'object') {
        providers[id] = convertOpenCodeEntry(entry);
      }
    }
  }

  let mode: OrchestratorMode = DEFAULT_CONFIG.mode;
  let rewritePolicy: RewritePolicy = DEFAULT_CONFIG.rewritePolicy;
  let activeProvider =
    typeof raw.activeProvider === 'string' && raw.activeProvider.trim()
      ? raw.activeProvider.trim()
      : DEFAULT_CONFIG.activeProvider;
  let activeModel =
    typeof raw.activeModel === 'string' && raw.activeModel.trim()
      ? raw.activeModel.trim()
      : DEFAULT_CONFIG.activeModel;

  const rawMode = typeof raw.mode === 'string' ? raw.mode : '';
  const hasExplicitExternalProvider =
    activeProvider !== 'local' && activeProvider !== 'agy' && Boolean(providers[activeProvider]);

  if (isV1) {
    if (hasExplicitExternalProvider || rawMode === 'confirm_always' || rawMode === 'full_autopilot') {
      const mapped = normalizeModeInput(rawMode);
      mode = mapped?.mode ?? 'rewrite';
      rewritePolicy = mapped?.rewritePolicy ?? 'smart';
    } else {
      mode = 'hint';
      activeProvider = 'local';
      activeModel = 'bm25f';
    }
  } else {
    const mapped = normalizeModeInput(rawMode);
    if (mapped) {
      mode = mapped.mode;
      if (mapped.rewritePolicy) rewritePolicy = mapped.rewritePolicy;
    }
    if (typeof raw.rewritePolicy === 'string' && VALID_POLICIES.has(raw.rewritePolicy)) {
      rewritePolicy = raw.rewritePolicy as RewritePolicy;
    }
  }

  const language: UiLanguage =
    typeof raw.language === 'string' && VALID_LANGS.has(raw.language)
      ? (raw.language as UiLanguage)
      : 'auto';

  const clampNum = (v: unknown, min: number, max: number, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.floor(v))) : fallback;

  const strArray = (v: unknown): readonly string[] =>
    Array.isArray(v)
      ? Array.from(new Set(v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim())))
      : [];

  const trustedWorkspaces = strArray(raw.trustedWorkspaces).map(canonicalizeWorkspacePath);

  return {
    configVersion: 2,
    mode,
    rewritePolicy,
    language,
    activeProvider,
    activeModel,
    stopGate: typeof raw.stopGate === 'boolean' ? raw.stopGate : DEFAULT_CONFIG.stopGate,
    reactiveOnShellError:
      typeof raw.reactiveOnShellError === 'boolean'
        ? raw.reactiveOnShellError
        : typeof raw.reactiveLlm === 'boolean'
          ? raw.reactiveLlm
          : DEFAULT_CONFIG.reactiveOnShellError,
    redactSecrets: typeof raw.redactSecrets === 'boolean' ? raw.redactSecrets : true,
    rerankTimeoutMs: clampNum(raw.rerankTimeoutMs, 1000, 10000, DEFAULT_CONFIG.rerankTimeoutMs),
    rewriteTimeoutMs: clampNum(raw.rewriteTimeoutMs, 2000, 20000, DEFAULT_CONFIG.rewriteTimeoutMs),
    timeoutMs: clampNum(raw.timeoutMs, 1000, 20000, DEFAULT_CONFIG.timeoutMs),
    showUserCard: typeof raw.showUserCard === 'boolean' ? raw.showUserCard : DEFAULT_CONFIG.showUserCard,
    uiIdleTimeoutMinutes: clampNum(raw.uiIdleTimeoutMinutes, 5, 240, DEFAULT_CONFIG.uiIdleTimeoutMinutes),
    ...(typeof raw.agyBinary === 'string' && raw.agyBinary.trim() ? { agyBinary: raw.agyBinary.trim() } : {}),
    ...(Array.isArray(raw.agyArgs) ? { agyArgs: strArray(raw.agyArgs) } : {}),
    trustedWorkspaces: Array.from(new Set(trustedWorkspaces)),
    pinnedSkills: strArray(raw.pinnedSkills),
    blockedSkills: strArray(raw.blockedSkills),
    ...(raw.customSynonyms && typeof raw.customSynonyms === 'object' && !Array.isArray(raw.customSynonyms)
      ? { customSynonyms: raw.customSynonyms as Readonly<Record<string, readonly string[]>> }
      : {}),
    providers,
  };
}

export function loadConfigStrict(customPath?: string): OrchestratorConfig {
  const filePath = getConfigPath(customPath);
  if (!existsSync(filePath)) {
    return { ...DEFAULT_CONFIG };
  }
  const rawText = readFileSync(filePath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(
      `Corrupt config JSON at ${filePath}: ${err instanceof Error ? err.message : String(err)}. Refusing to overwrite; fix or restore from backup.`,
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid config root in ${filePath}: expected JSON object.`);
  }
  return validateAndMigrateRawConfig(parsed as Record<string, unknown>);
}

export function loadConfig(customPath?: string): OrchestratorConfig {
  try {
    return loadConfigStrict(customPath);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function mergeConfig(
  base: OrchestratorConfig,
  patch: Partial<OrchestratorConfig>,
): OrchestratorConfig {
  const mode = patch.mode && isValidMode(patch.mode) ? patch.mode : base.mode;
  const rewritePolicy =
    patch.rewritePolicy && VALID_POLICIES.has(patch.rewritePolicy) ? patch.rewritePolicy : base.rewritePolicy;
  const mergedProviders: Record<string, StandardProviderConfig> = {
    ...base.providers,
    ...(patch.providers ?? {}),
  };
  if (patch.provider) {
    for (const [id, entry] of Object.entries(patch.provider)) {
      mergedProviders[id] = convertOpenCodeEntry(entry);
    }
  }
  return {
    ...base,
    ...patch,
    configVersion: 2,
    mode,
    rewritePolicy,
    providers: mergedProviders,
    provider: undefined,
  };
}

export function saveConfig(config: OrchestratorConfig, customPath?: string): string {
  const filePath = getConfigPath(customPath);
  if (existsSync(filePath)) {
    const existingText = readFileSync(filePath, 'utf8');
    try {
      JSON.parse(existingText);
    } catch {
      throw new Error(
        `Refusing to overwrite corrupt config file at ${filePath}. Inspect or remove it manually first.`,
      );
    }
  }
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const clean: Record<string, unknown> = { ...config, configVersion: 2 };
  delete clean.provider;
  const serialized = `${JSON.stringify(clean, null, 2)}\n`;
  const tmpPath = `${filePath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(tmpPath, 0o600);
  } catch {
    // Non-POSIX
  }
  renameSync(tmpPath, filePath);
  try {
    chmodSync(filePath, 0o600);
  } catch {
    // Non-POSIX
  }
  return filePath;
}

export function trustWorkspace(dirPath: string, customPath?: string): { readonly canonicalPath: string; readonly configPath: string } {
  const canonicalPath = canonicalizeWorkspacePath(dirPath);
  const current = loadConfigStrict(customPath);
  const next = mergeConfig(current, {
    trustedWorkspaces: Array.from(new Set([...current.trustedWorkspaces, canonicalPath])),
  });
  const configPath = saveConfig(next, customPath);
  return { canonicalPath, configPath };
}

export function untrustWorkspace(dirPath: string, customPath?: string): { readonly canonicalPath: string; readonly configPath: string } {
  const canonicalPath = canonicalizeWorkspacePath(dirPath);
  const current = loadConfigStrict(customPath);
  const next = mergeConfig(current, {
    trustedWorkspaces: current.trustedWorkspaces.filter((p) => p !== canonicalPath),
  });
  const configPath = saveConfig(next, customPath);
  return { canonicalPath, configPath };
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
  if (kind === 'ollama') return 'http://127.0.0.1:11434/v1';
  return CANONICAL_PROVIDER_URLS[kind];
}

export function isCanonicalLockedKind(kind: ProviderKind): boolean {
  return Boolean(CANONICAL_PROVIDER_URLS[kind]);
}

export function findAgyBinary(preferred?: string): string | undefined {
  const candidates = [
    preferred,
    process.env.AGY_BINARY,
    '/usr/bin/agy',
    '/usr/local/bin/agy',
    join(homedir(), '.local', 'bin', 'agy'),
  ].filter((x): x is string => Boolean(x));

  for (const bin of candidates) {
    if (existsSync(bin)) return bin;
  }
  return undefined;
}

export function isRecommendedFastModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes('flash') ||
    lower.includes('mini') ||
    lower.includes('haiku') ||
    lower.includes('hydrogen-low') ||
    lower.includes('nano') ||
    lower.includes('instant') ||
    lower.includes('8b')
  );
}

export function listConfiguredProviderIds(config: OrchestratorConfig): readonly string[] {
  const ids = new Set<string>(['local']);
  if (findAgyBinary(config.agyBinary)) {
    ids.add('agy');
  }
  for (const id of Object.keys(config.providers)) ids.add(id);
  return Array.from(ids);
}

export function resolveProvider(
  config: OrchestratorConfig,
  providerId?: string,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedProvider {
  const targetId = providerId || config.activeProvider || 'local';

  if (targetId === 'local') {
    return {
      id: 'local',
      kind: 'local',
      name: 'Local BM25F (Zero Network)',
      declaredModels: [
        { id: 'bm25f', name: 'Local BM25F + RU/EN Stemmer', providerId: 'local', source: 'local', recommended: true },
      ],
    };
  }

  if (targetId === 'agy') {
    return {
      id: 'agy',
      kind: 'agy',
      name: 'Antigravity CLI (agy)',
      declaredModels: [
        {
          id: 'gemini-4-hydrogen-low',
          name: 'Gemini Flash (agy)',
          providerId: 'agy',
          source: 'agy',
          recommended: true,
        },
      ],
      agyBinary: findAgyBinary(config.agyBinary),
      agyArgs: config.agyArgs,
    };
  }

  const std = config.providers[targetId];
  if (std) {
    const apiKey = expandEnvValue(std.apiKey, env);
    const kind = std.kind;
    const baseURL = CANONICAL_PROVIDER_URLS[kind] ?? (std.baseURL?.trim().replace(/\/+$/, '') || defaultBaseUrlForKind(kind));
    const declaredModels: DiscoveredModel[] = Object.entries(std.models ?? {}).map(([modelId, meta]) => ({
      id: modelId,
      name: meta?.name || modelId,
      providerId: targetId,
      source: 'config',
      recommended: isRecommendedFastModel(modelId),
    }));
    return {
      id: targetId,
      kind,
      name: std.name || targetId,
      apiKey,
      baseURL,
      headers: std.headers,
      declaredModels,
    };
  }

  return {
    id: 'local',
    kind: 'local',
    name: 'Local BM25F (Zero Network)',
    declaredModels: [
      { id: 'bm25f', name: 'Local BM25F + RU/EN Stemmer', providerId: 'local', source: 'local', recommended: true },
    ],
  };
}

export function importOpenCodeProvidersFromObject(
  parsed: { readonly provider?: Readonly<Record<string, OpenCodeProviderConfig>> },
  options?: { readonly configPath?: string; readonly activateFirst?: boolean },
): { readonly importedIds: readonly string[]; readonly configPath: string } {
  if (!parsed.provider || typeof parsed.provider !== 'object' || Object.keys(parsed.provider).length === 0) {
    throw new Error('OpenCode config does not contain a non-empty "provider" object.');
  }
  const current = loadConfigStrict(options?.configPath);
  const nextProviders: Record<string, StandardProviderConfig> = { ...current.providers };
  const importedIds: string[] = [];

  for (const [rawId, entry] of Object.entries(parsed.provider)) {
    const id = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
    if (!id || id === 'local' || id === 'agy') continue;
    nextProviders[id] = convertOpenCodeEntry(entry);
    importedIds.push(id);
  }

  if (importedIds.length === 0) {
    throw new Error('No valid custom providers found in OpenCode JSON.');
  }

  const firstId = importedIds[0]!;
  const firstModels = Object.keys(nextProviders[firstId]?.models ?? {});
  const updated = mergeConfig(current, {
    providers: nextProviders,
    ...(options?.activateFirst
      ? {
          activeProvider: firstId,
          activeModel: firstModels[0] || current.activeModel,
        }
      : {}),
  });

  const savedPath = saveConfig(updated, options?.configPath);
  return { importedIds, configPath: savedPath };
}

export function importOpenCodeProviders(
  sourceFilePath: string,
  customConfigPath?: string,
  activateFirst = false,
): { readonly importedIds: readonly string[]; readonly configPath: string } {
  const raw = readFileSync(sourceFilePath, 'utf8');
  const parsed = JSON.parse(raw) as {
    readonly provider?: Readonly<Record<string, OpenCodeProviderConfig>>;
  };
  return importOpenCodeProvidersFromObject(parsed, {
    configPath: customConfigPath,
    activateFirst,
  });
}
