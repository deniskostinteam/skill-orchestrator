import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ResolvedProvider } from '../config/types.js';

const execFileAsync = promisify(execFile);

export interface LlmJsonRequest {
  readonly provider: ResolvedProvider;
  readonly model: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly timeoutMs: number;
  readonly fetchImpl?: typeof fetch;
}

export function extractJsonObject<T = Record<string, unknown>>(rawText: string): T | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() || trimmed;

  try {
    const parsed = JSON.parse(candidate) as T;
    if (parsed && typeof parsed === 'object') {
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
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function callLlmJson<T = Record<string, unknown>>(req: LlmJsonRequest): Promise<T> {
  const fetchFn = req.fetchImpl ?? fetch;
  let text: string;

  if (req.provider.kind === 'agy') {
    text = await callAgyCli(req);
  } else if (req.provider.kind === 'gemini') {
    text = await callGeminiApi(req, fetchFn);
  } else if (req.provider.kind === 'anthropic') {
    text = await callAnthropicApi(req, fetchFn);
  } else {
    text = await callOpenAiCompatibleApi(req, fetchFn);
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
  const effectiveTimeout = Math.max(req.timeoutMs, 24000);
  const timeoutSec = Math.max(10, Math.floor(effectiveTimeout / 1000));
  const args = [
    '-p',
    combinedPrompt,
    '--model',
    req.model || 'gemini-4-hydrogen-low',
    '--effort',
    'low',
    '--disable-slash-commands',
    '--output-format',
    'text',
    '--print-timeout',
    `${timeoutSec}s`,
  ];
  const { stdout } = await execFileAsync(bin, args, {
    timeout: effectiveTimeout + 2000,
    maxBuffer: 2 * 1024 * 1024,
    env: {
      ...process.env,
      SKILL_ORCHESTRATOR_INTERNAL: '1',
    },
  });
  return stdout;
}

async function callGeminiApi(req: LlmJsonRequest, fetchFn: typeof fetch): Promise<string> {
  if (!req.provider.apiKey) {
    throw new Error(`Missing API key for provider "${req.provider.id}"`);
  }
  const baseURL = (req.provider.baseURL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const modelPath = req.model.startsWith('models/') ? req.model : `models/${req.model}`;
  const url = `${baseURL}/${modelPath}:generateContent?key=${encodeURIComponent(req.provider.apiKey)}`;

  const payload = {
    systemInstruction: { parts: [{ text: req.systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
    },
  };

  const res = await fetchJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }, req.timeoutMs, fetchFn);
  const data = (await res.json()) as {
    readonly candidates?: readonly {
      readonly content?: { readonly parts?: readonly { readonly text?: string }[] };
    }[];
  };
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
}

async function callAnthropicApi(req: LlmJsonRequest, fetchFn: typeof fetch): Promise<string> {
  if (!req.provider.apiKey) {
    throw new Error(`Missing API key for provider "${req.provider.id}"`);
  }
  const baseURL = (req.provider.baseURL || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
  const payload = {
    model: req.model,
    max_tokens: 1400,
    temperature: 0.2,
    system: req.systemPrompt,
    messages: [{ role: 'user', content: req.userPrompt }],
  };
  const res = await fetchJson(
    `${baseURL}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': req.provider.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
    },
    req.timeoutMs,
    fetchFn,
  );
  const data = (await res.json()) as {
    readonly content?: readonly { readonly type?: string; readonly text?: string }[];
  };
  return data.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') ?? '';
}

async function callOpenAiCompatibleApi(req: LlmJsonRequest, fetchFn: typeof fetch): Promise<string> {
  const baseURL = (req.provider.baseURL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(req.provider.headers ?? {}),
  };
  if (req.provider.apiKey) {
    headers.Authorization = `Bearer ${req.provider.apiKey}`;
  }
  const payload: Record<string, unknown> = {
    model: req.model,
    temperature: 0.2,
    messages: [
      { role: 'system', content: req.systemPrompt },
      { role: 'user', content: req.userPrompt },
    ],
  };

  const res = await fetchJson(
    `${baseURL}/chat/completions`,
    { method: 'POST', headers, body: JSON.stringify(payload) },
    req.timeoutMs,
    fetchFn,
  );
  const data = (await res.json()) as {
    readonly choices?: readonly { readonly message?: { readonly content?: string } }[];
  };
  return data.choices?.[0]?.message?.content ?? '';
}

async function fetchJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 180)}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}
