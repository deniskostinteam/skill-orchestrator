import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ResolvedProvider } from '../config/types.js';
import { safeHttpRequest } from '../security/ssrf.js';

const execFileAsync = promisify(execFile);

export interface LlmJsonRequest {
  readonly provider: ResolvedProvider;
  readonly model: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly timeoutMs: number;
  readonly maxTokens?: number;
  readonly allowLoopback?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export function extractJsonObject<T = Record<string, unknown>>(rawText: string): T | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() || trimmed;

  try {
    const parsed = JSON.parse(candidate) as T;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // Fallback to balanced brace extraction below
  }

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const slice = candidate.slice(firstBrace, lastBrace + 1);
      const parsed = JSON.parse(slice) as T;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function callLlmJson<T = Record<string, unknown>>(req: LlmJsonRequest): Promise<T> {
  if (req.provider.kind === 'local') {
    throw new Error('Local provider does not make network LLM calls');
  }

  let text: string;
  if (req.provider.kind === 'agy') {
    text = await callAgyCli(req);
  } else if (req.provider.kind === 'gemini') {
    text = await callGeminiApi(req);
  } else if (req.provider.kind === 'anthropic') {
    text = await callAnthropicApi(req);
  } else {
    text = await callOpenAiCompatibleApi(req);
  }

  const parsed = extractJsonObject<T>(text);
  if (!parsed) {
    throw new Error(`Model did not return valid JSON (received ${text.slice(0, 120)})`);
  }
  return parsed;
}

async function callAgyCli(req: LlmJsonRequest): Promise<string> {
  const bin = req.provider.agyBinary;
  if (!bin) {
    throw new Error('agy binary not found');
  }
  const combinedPrompt = `${req.systemPrompt}\n\n---\n\n${req.userPrompt}\n\nRespond ONLY with a valid raw JSON object.`;
  const effectiveTimeout = Math.max(2000, req.timeoutMs);
  const timeoutSec = Math.max(2, Math.floor(effectiveTimeout / 1000));
  const extraArgs = req.provider.agyArgs ?? ['--effort', 'low', '--disable-slash-commands'];
  const args = [
    '-p',
    combinedPrompt,
    '--model',
    req.model || 'gemini-4-hydrogen-low',
    ...extraArgs,
    '--output-format',
    'text',
    '--print-timeout',
    `${timeoutSec}s`,
  ];
  const { stdout } = await execFileAsync(bin, args, {
    timeout: effectiveTimeout + 500,
    maxBuffer: 2 * 1024 * 1024,
    env: {
      ...process.env,
      SKILL_ORCHESTRATOR_INTERNAL: '1',
    },
  });
  return stdout;
}

async function callGeminiApi(req: LlmJsonRequest): Promise<string> {
  if (!req.provider.apiKey) {
    throw new Error(`Missing API key for provider "${req.provider.id}"`);
  }
  const baseURL = (req.provider.baseURL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const modelPath = req.model.startsWith('models/') ? req.model : `models/${req.model}`;
  const url = `${baseURL}/${modelPath}:generateContent`;

  const payload = {
    systemInstruction: { parts: [{ text: req.systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      ...(req.maxTokens ? { maxOutputTokens: req.maxTokens } : {}),
    },
  };

  const bodyText = await httpPostJson(
    url,
    {
      'Content-Type': 'application/json',
      'x-goog-api-key': req.provider.apiKey,
    },
    JSON.stringify(payload),
    req.timeoutMs,
    false,
    req.fetchImpl,
  );

  const data = JSON.parse(bodyText) as {
    readonly candidates?: readonly {
      readonly content?: { readonly parts?: readonly { readonly text?: string }[] };
    }[];
  };
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
}

async function callAnthropicApi(req: LlmJsonRequest): Promise<string> {
  if (!req.provider.apiKey) {
    throw new Error(`Missing API key for provider "${req.provider.id}"`);
  }
  const baseURL = (req.provider.baseURL || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
  const payload = {
    model: req.model,
    max_tokens: req.maxTokens ?? 1000,
    system: req.systemPrompt,
    messages: [{ role: 'user', content: req.userPrompt }],
  };
  const bodyText = await httpPostJson(
    `${baseURL}/messages`,
    {
      'Content-Type': 'application/json',
      'x-api-key': req.provider.apiKey,
      'anthropic-version': '2023-06-01',
    },
    JSON.stringify(payload),
    req.timeoutMs,
    false,
    req.fetchImpl,
  );

  const data = JSON.parse(bodyText) as {
    readonly content?: readonly { readonly type?: string; readonly text?: string }[];
  };
  return data.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') ?? '';
}

async function callOpenAiCompatibleApi(req: LlmJsonRequest): Promise<string> {
  const baseURL = (req.provider.baseURL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(req.provider.headers ?? {}),
  };
  if (req.provider.apiKey) {
    headers.Authorization = `Bearer ${req.provider.apiKey}`;
  }

  const allowLoopback = req.provider.kind === 'ollama' && req.allowLoopback !== false;
  const basePayload: Record<string, unknown> = {
    model: req.model,
    messages: [
      { role: 'system', content: req.systemPrompt },
      { role: 'user', content: req.userPrompt },
    ],
    ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
  };

  let bodyText: string;
  try {
    bodyText = await httpPostJson(
      `${baseURL}/chat/completions`,
      headers,
      JSON.stringify({ ...basePayload, response_format: { type: 'json_object' } }),
      req.timeoutMs,
      allowLoopback,
      req.fetchImpl,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('HTTP 400')) {
      bodyText = await httpPostJson(
        `${baseURL}/chat/completions`,
        headers,
        JSON.stringify(basePayload),
        req.timeoutMs,
        allowLoopback,
        req.fetchImpl,
      );
    } else {
      throw err;
    }
  }

  const data = JSON.parse(bodyText) as {
    readonly choices?: readonly { readonly message?: { readonly content?: string } }[];
  };
  return data.choices?.[0]?.message?.content ?? '';
}

async function httpPostJson(
  url: string,
  headers: Readonly<Record<string, string>>,
  body: string,
  timeoutMs: number,
  allowLoopback: boolean,
  fetchImpl?: typeof fetch,
): Promise<string> {
  if (fetchImpl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { ...headers },
        body,
        redirect: 'error',
        signal: controller.signal,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 180)}`);
      }
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  const res = await safeHttpRequest(url, {
    method: 'POST',
    headers,
    body,
    timeoutMs,
    allowLoopback,
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status}: ${res.body.slice(0, 180)}`);
  }
  return res.body;
}
