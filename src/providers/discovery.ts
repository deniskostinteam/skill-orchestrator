import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  CANONICAL_PROVIDER_URLS,
  defaultBaseUrlForKind,
  detectProviderKind,
  findAgyBinary,
  isRecommendedFastModel,
} from '../config/store.js';
import type { DiscoveredModel, ProviderKind, ResolvedProvider } from '../config/types.js';
import { safeHttpRequest } from '../security/ssrf.js';

const execFileAsync = promisify(execFile);

const EXCLUDED_MODEL_PATTERNS = [
  'embedding',
  'text-embedding',
  'whisper',
  'tts',
  'dall-e',
  'imagen',
  'veo',
  'moderation',
  'realtime',
  'audio',
  'transcribe',
  'aqa',
  'lyria',
  'babbage',
  'davinci',
];

export function isChatCapableModelId(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return !EXCLUDED_MODEL_PATTERNS.some((pat) => lower.includes(pat));
}

export interface DiscoveryResult {
  readonly providerId: string;
  readonly kind: ProviderKind;
  readonly models: readonly DiscoveredModel[];
  readonly warning?: string;
}

export interface DiscoveryInput {
  readonly providerId?: string;
  readonly kind?: ProviderKind;
  readonly apiKey?: string;
  readonly baseURL?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly declaredModels?: readonly DiscoveredModel[];
  readonly agyBinary?: string;
  readonly timeoutMs?: number;
  readonly allowLoopback?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export async function discoverModelsFromProvider(
  resolved: ResolvedProvider,
  options?: { readonly timeoutMs?: number; readonly allowLoopback?: boolean; readonly fetchImpl?: typeof fetch },
): Promise<DiscoveryResult> {
  return discoverModels({
    providerId: resolved.id,
    kind: resolved.kind,
    apiKey: resolved.apiKey,
    baseURL: resolved.baseURL,
    headers: resolved.headers,
    declaredModels: resolved.declaredModels,
    agyBinary: resolved.agyBinary,
    timeoutMs: options?.timeoutMs,
    allowLoopback: options?.allowLoopback,
    fetchImpl: options?.fetchImpl,
  });
}

export async function discoverModels(input: DiscoveryInput): Promise<DiscoveryResult> {
  const kind = input.kind ?? detectProviderKind(input.apiKey, input.baseURL);
  const providerId = input.providerId || kind;
  const timeoutMs = input.timeoutMs ?? 8000;
  const declared = input.declaredModels ?? [];

  if (kind === 'local') {
    return {
      providerId: 'local',
      kind: 'local',
      models: [
        { id: 'bm25f', name: 'Local BM25F + RU/EN Stemmer', providerId: 'local', source: 'local', recommended: true },
      ],
    };
  }

  if (kind === 'agy') {
    return discoverAgyModels(providerId, input.agyBinary || findAgyBinary(), timeoutMs);
  }

  const baseURL = (
    CANONICAL_PROVIDER_URLS[kind] ||
    input.baseURL ||
    defaultBaseUrlForKind(kind) ||
    ''
  ).replace(/\/+$/, '');

  if (!baseURL) {
    return {
      providerId,
      kind,
      models: sortModels(declared),
      warning: declared.length > 0 ? undefined : 'Base URL is required to query models.',
    };
  }

  const allowLoopback = kind === 'ollama' && input.allowLoopback !== false;

  try {
    let apiModels: readonly DiscoveredModel[] = [];
    if (kind === 'gemini') {
      apiModels = await fetchGeminiModels(providerId, baseURL, input.apiKey, timeoutMs, input.fetchImpl);
    } else if (kind === 'anthropic') {
      apiModels = await fetchAnthropicModels(providerId, baseURL, input.apiKey, timeoutMs, input.fetchImpl);
    } else {
      apiModels = await fetchOpenAICompatibleModels(
        providerId,
        baseURL,
        input.apiKey,
        input.headers,
        timeoutMs,
        allowLoopback,
        input.fetchImpl,
      );
    }

    const merged = mergeDeclaredAndApi(declared, apiModels);
    return { providerId, kind, models: sortModels(merged) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (declared.length > 0) {
      return {
        providerId,
        kind,
        models: sortModels(declared),
        warning: `Live /models check skipped (${message}); using ${declared.length} model(s) declared in config.`,
      };
    }
    return {
      providerId,
      kind,
      models: [],
      warning: `Failed to fetch models from ${baseURL}: ${message}`,
    };
  }
}

async function httpGetJson<T>(
  url: string,
  headers: Readonly<Record<string, string>>,
  timeoutMs: number,
  allowLoopback: boolean,
  fetchImpl?: typeof fetch,
): Promise<T> {
  if (fetchImpl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: { ...headers },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  const res = await safeHttpRequest(url, {
    method: 'GET',
    headers,
    timeoutMs,
    allowLoopback,
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status} ${res.statusText}`);
  }
  return JSON.parse(res.body) as T;
}

async function fetchGeminiModels(
  providerId: string,
  baseURL: string,
  apiKey: string | undefined,
  timeoutMs: number,
  fetchImpl?: typeof fetch,
): Promise<readonly DiscoveredModel[]> {
  if (!apiKey) {
    throw new Error('Missing Gemini API key');
  }
  const url = `${baseURL}/models?pageSize=100`;
  const body = await httpGetJson<{
    readonly models?: readonly {
      readonly name?: string;
      readonly displayName?: string;
      readonly supportedGenerationMethods?: readonly string[];
    }[];
  }>(url, { Accept: 'application/json', 'x-goog-api-key': apiKey }, timeoutMs, false, fetchImpl);

  const list = body.models ?? [];
  return list
    .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => {
      const id = (m.name ?? '').replace(/^models\//, '');
      return {
        id,
        name: m.displayName || id,
        providerId,
        source: 'api' as const,
        recommended: isRecommendedFastModel(id),
      };
    })
    .filter((m) => m.id.length > 0 && isChatCapableModelId(m.id));
}

async function fetchAnthropicModels(
  providerId: string,
  baseURL: string,
  apiKey: string | undefined,
  timeoutMs: number,
  fetchImpl?: typeof fetch,
): Promise<readonly DiscoveredModel[]> {
  if (!apiKey) {
    throw new Error('Missing Anthropic API key');
  }
  const body = await httpGetJson<{
    readonly data?: readonly { readonly id?: string; readonly display_name?: string }[];
  }>(
    `${baseURL}/models`,
    {
      Accept: 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    timeoutMs,
    false,
    fetchImpl,
  );
  return (body.data ?? [])
    .filter((m) => Boolean(m.id) && isChatCapableModelId(m.id!))
    .map((m) => ({
      id: m.id!,
      name: m.display_name || m.id!,
      providerId,
      source: 'api' as const,
      recommended: isRecommendedFastModel(m.id!),
    }));
}

async function fetchOpenAICompatibleModels(
  providerId: string,
  baseURL: string,
  apiKey: string | undefined,
  extraHeaders: Readonly<Record<string, string>> | undefined,
  timeoutMs: number,
  allowLoopback: boolean,
  fetchImpl?: typeof fetch,
): Promise<readonly DiscoveredModel[]> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(extraHeaders ?? {}),
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const body = await httpGetJson<{
    readonly data?: readonly { readonly id?: string; readonly name?: string }[];
    readonly models?: readonly { readonly id?: string; readonly name?: string }[];
  }>(`${baseURL}/models`, headers, timeoutMs, allowLoopback, fetchImpl);
  const rawList = body.data ?? body.models ?? [];
  return rawList
    .filter((m) => Boolean(m.id) && isChatCapableModelId(m.id!))
    .map((m) => ({
      id: m.id!,
      name: m.name || m.id!,
      providerId,
      source: 'api' as const,
      recommended: isRecommendedFastModel(m.id!),
    }));
}

async function discoverAgyModels(
  providerId: string,
  agyBinary: string | undefined,
  timeoutMs: number,
): Promise<DiscoveryResult> {
  if (!agyBinary) {
    return {
      providerId,
      kind: 'agy',
      models: [],
      warning: 'Antigravity CLI (agy) binary not found on this machine.',
    };
  }
  try {
    const { stdout } = await execFileAsync(agyBinary, ['models'], {
      timeout: timeoutMs,
      env: { ...process.env, SKILL_ORCHESTRATOR_INTERNAL: '1' },
    });
    const models: DiscoveredModel[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('Fetching')) continue;
      const parts = trimmed.split('\t');
      if (parts.length >= 2 && parts[0]) {
        const id = parts[0].trim();
        const name = parts[1]!.trim();
        if (isChatCapableModelId(id)) {
          models.push({
            id,
            name,
            providerId,
            source: 'agy',
            recommended: isRecommendedFastModel(id),
          });
        }
      }
    }
    return { providerId, kind: 'agy', models: sortModels(models) };
  } catch (err) {
    return {
      providerId,
      kind: 'agy',
      models: [],
      warning: `Failed to query agy models: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function mergeDeclaredAndApi(
  declared: readonly DiscoveredModel[],
  apiModels: readonly DiscoveredModel[],
): readonly DiscoveredModel[] {
  const map = new Map<string, DiscoveredModel>();
  for (const m of apiModels) map.set(m.id, m);
  for (const m of declared) map.set(m.id, m);
  return Array.from(map.values());
}

function sortModels(models: readonly DiscoveredModel[]): readonly DiscoveredModel[] {
  return [...models].sort((a, b) => {
    if (a.source === 'config' && b.source !== 'config') return -1;
    if (b.source === 'config' && a.source !== 'config') return 1;
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}
