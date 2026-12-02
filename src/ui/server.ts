import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { buildAdapterContext, detectAllHosts, listAdapters } from '../adapters/registry.js';
import {
  CANONICAL_PROVIDER_URLS,
  defaultBaseUrlForKind,
  importOpenCodeProvidersFromObject,
  isCanonicalLockedKind,
  isValidMode,
  loadConfigStrict,
  maskSecret,
  mergeConfig,
  saveConfig,
  trustWorkspace,
  untrustWorkspace,
} from '../config/store.js';
import type { OpenCodeProviderConfig, ProviderKind, StandardProviderConfig } from '../config/types.js';
import { orchestratePrompt } from '../core/rewriter.js';
import { loadOrBuildSkillIndex } from '../indexer/scanner.js';
import { discoverModelsFromProvider } from '../providers/discovery.js';
import { renderWebUiHtml } from './template.js';

export interface UiServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly configPath?: string;
  readonly homeDir?: string;
  readonly idleTimeoutMinutes?: number;
  readonly instanceId?: string;
}

export interface RunningUiServer {
  readonly server: Server;
  readonly host: string;
  readonly port: number;
  readonly instanceId: string;
  readonly issueTicket: () => string;
  readonly getLoginUrl: () => string;
  readonly close: () => Promise<void>;
}

const SESSION_COOKIE_NAME = 'orch_session';
const SESSION_MAX_AGE_SEC = 12 * 60 * 60;
const TICKET_TTL_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 256 * 1024;

const CSP_HEADER =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

interface SessionRecord {
  readonly id: string;
  readonly csrfToken: string;
  readonly expiresAt: number;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function parseCookies(req: IncomingMessage): Readonly<Record<string, string>> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

function setSecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', CSP_HEADER);
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  setSecurityHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(`${JSON.stringify(payload)}\n`);
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Expected JSON object body'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function isOriginAllowed(req: IncomingMessage, boundPort: number): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const hostHeader = req.headers.host ?? '';
    if (hostHeader && parsed.host === hostHeader) return true;
    const isLocalHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
    return isLocalHost && Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)) === boundPort;
  } catch {
    return false;
  }
}

export async function startUiServer(options: UiServerOptions = {}): Promise<RunningUiServer> {
  const bindHost = options.host ?? '127.0.0.1';
  const requestedPort = options.port ?? 4789;
  const instanceId = options.instanceId ?? randomBytes(12).toString('hex');
  const sessionSecret = randomBytes(32).toString('hex');

  const tickets = new Map<string, number>();
  const sessions = new Map<string, SessionRecord>();
  let lastActivityMs = Date.now();
  let actualPort = requestedPort;

  const signSessionId = (sid: string): string =>
    createHmac('sha256', sessionSecret).update(sid).digest('hex');

  const issueTicket = (): string => {
    const now = Date.now();
    for (const [k, exp] of tickets.entries()) {
      if (exp < now) tickets.delete(k);
    }
    const code = randomBytes(24).toString('hex');
    tickets.set(code, now + TICKET_TTL_MS);
    return code;
  };

  const consumeTicket = (candidate: string): boolean => {
    const now = Date.now();
    for (const [stored, exp] of tickets.entries()) {
      if (exp < now) {
        tickets.delete(stored);
        continue;
      }
      if (safeEqual(stored, candidate)) {
        tickets.delete(stored);
        return true;
      }
    }
    return false;
  };

  const getAuthenticatedSession = (req: IncomingMessage): SessionRecord | null => {
    const cookies = parseCookies(req);
    const raw = cookies[SESSION_COOKIE_NAME];
    if (!raw) return null;
    const dot = raw.indexOf('.');
    if (dot <= 0) return null;
    const sid = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expected = signSessionId(sid);
    if (!safeEqual(sig, expected)) return null;
    const rec = sessions.get(sid);
    if (!rec || rec.expiresAt < Date.now()) {
      sessions.delete(sid);
      return null;
    }
    return rec;
  };

  const htmlPage = renderWebUiHtml(bindHost);

  const server = createServer(async (req, res) => {
    lastActivityMs = Date.now();
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const pathname = url.pathname;
    const method = (req.method ?? 'GET').toUpperCase();

    try {
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { ok: true, version: '2.0.0', instanceId });
        return;
      }

      if (method === 'GET' && pathname === '/') {
        setSecurityHeaders(res);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(htmlPage);
        return;
      }

      if (method === 'POST' && pathname === '/api/auth') {
        if (!isOriginAllowed(req, actualPort)) {
          sendJson(res, 403, { error: 'Forbidden origin' });
          return;
        }
        const body = await readJsonBody(req);
        const ticket = typeof body.ticket === 'string' ? body.ticket.trim() : '';
        if (!ticket || !consumeTicket(ticket)) {
          sendJson(res, 401, { error: 'Invalid or expired one-time ticket' });
          return;
        }
        const sid = randomBytes(24).toString('hex');
        const csrfToken = randomBytes(24).toString('hex');
        sessions.set(sid, {
          id: sid,
          csrfToken,
          expiresAt: Date.now() + SESSION_MAX_AGE_SEC * 1000,
        });
        const cookieVal = `${sid}.${signSessionId(sid)}`;
        const isHttps = req.headers['x-forwarded-proto'] === 'https';
        const cookieFlags = [
          `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieVal)}`,
          'HttpOnly',
          'SameSite=Strict',
          'Path=/',
          `Max-Age=${SESSION_MAX_AGE_SEC}`,
          ...(isHttps ? ['Secure'] : []),
        ].join('; ');
        res.setHeader('Set-Cookie', cookieFlags);
        sendJson(res, 200, { ok: true, csrfToken });
        return;
      }

      const session = getAuthenticatedSession(req);
      if (!session) {
        sendJson(res, 401, { error: 'Authentication required' });
        return;
      }

      if (method === 'GET' && pathname === '/api/session') {
        sendJson(res, 200, { authenticated: true, csrfToken: session.csrfToken });
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        if (!isOriginAllowed(req, actualPort)) {
          sendJson(res, 403, { error: 'Forbidden origin' });
          return;
        }
        const hdrToken = String(req.headers['x-orch-token'] ?? '');
        if (!hdrToken || !safeEqual(hdrToken, session.csrfToken)) {
          sendJson(res, 403, { error: 'Invalid CSRF token' });
          return;
        }
      }

      if (method === 'GET' && pathname === '/api/state') {
        const config = loadConfigStrict(options.configPath);
        const index = loadOrBuildSkillIndex({
          homeDir: options.homeDir,
          trustedWorkspaces: config.trustedWorkspaces,
        });
        const ctx = buildAdapterContext({ homeDir: options.homeDir });
        const detected = detectAllHosts(ctx);
        const adapterMeta = new Map(listAdapters().map((a) => [a.id, a]));

        const providers = Object.entries(config.providers).map(([id, p]) => ({
          id,
          kind: p.kind,
          name: p.name ?? id,
          baseURL: p.baseURL ?? defaultBaseUrlForKind(p.kind),
          maskedKey: maskSecret(p.apiKey),
          models: Object.keys(p.models ?? {}),
        }));

        sendJson(res, 200, {
          config: {
            configVersion: config.configVersion,
            mode: config.mode,
            rewritePolicy: config.rewritePolicy,
            language: config.language,
            activeProvider: config.activeProvider,
            activeModel: config.activeModel,
            stopGate: config.stopGate,
            reactiveOnShellError: config.reactiveOnShellError,
            redactSecrets: config.redactSecrets,
            showUserCard: config.showUserCard,
            trustedWorkspaces: config.trustedWorkspaces,
          },
          providers,
          hosts: detected.map((d) => ({
            ...d,
            requiresWorkspace: adapterMeta.get(d.host)?.capabilities.requiresWorkspace ?? false,
          })),
          index: {
            skills: index.skills.length,
            plugins: index.plugins.length,
            subagents: index.subagents.length,
            conflicts: index.conflicts.length,
            registryHash: index.registryHash,
          },
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/settings') {
        const body = await readJsonBody(req);
        const current = loadConfigStrict(options.configPath);
        const patch: Record<string, unknown> = {};
        if (typeof body.mode === 'string') {
          if (!isValidMode(body.mode)) {
            sendJson(res, 400, { error: `Invalid mode "${body.mode}"` });
            return;
          }
          patch.mode = body.mode;
        }
        if (body.rewritePolicy === 'smart' || body.rewritePolicy === 'full' || body.rewritePolicy === 'confirm') {
          patch.rewritePolicy = body.rewritePolicy;
        }
        if (body.language === 'auto' || body.language === 'ru' || body.language === 'en') {
          patch.language = body.language;
        }
        if (typeof body.activeProvider === 'string' && body.activeProvider.trim()) {
          patch.activeProvider = body.activeProvider.trim();
        }
        if (typeof body.activeModel === 'string' && body.activeModel.trim()) {
          patch.activeModel = body.activeModel.trim();
        }
        if (typeof body.stopGate === 'boolean') patch.stopGate = body.stopGate;
        if (typeof body.reactiveOnShellError === 'boolean') patch.reactiveOnShellError = body.reactiveOnShellError;
        if (typeof body.redactSecrets === 'boolean') patch.redactSecrets = body.redactSecrets;
        if (typeof body.showUserCard === 'boolean') patch.showUserCard = body.showUserCard;

        const next = mergeConfig(current, patch);
        saveConfig(next, options.configPath);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'POST' && pathname === '/api/discover-models') {
        const body = await readJsonBody(req);
        const kind = (typeof body.kind === 'string' ? body.kind : 'openai-compatible') as ProviderKind;
        const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined;
        let baseURL = typeof body.baseURL === 'string' ? body.baseURL.trim().replace(/\/+$/, '') : undefined;

        if (isCanonicalLockedKind(kind)) {
          const canonical = CANONICAL_PROVIDER_URLS[kind]!;
          if (baseURL && baseURL !== canonical) {
            sendJson(res, 400, { error: `Base URL for "${kind}" is locked to ${canonical}` });
            return;
          }
          baseURL = canonical;
        }

        const allowLoopback = bindHost === '127.0.0.1' && kind === 'ollama';
        const disc = await discoverModelsFromProvider(
          {
            id: kind,
            kind,
            name: kind,
            apiKey,
            baseURL: baseURL || defaultBaseUrlForKind(kind),
            declaredModels: [],
          },
          { allowLoopback, timeoutMs: 7000 },
        );
        sendJson(res, 200, { ok: true, models: disc.models, ...(disc.warning ? { warning: disc.warning } : {}) });
        return;
      }

      if (method === 'POST' && pathname === '/api/provider') {
        const body = await readJsonBody(req);
        const rawId = typeof body.id === 'string' ? body.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-') : '';
        if (!rawId || rawId === 'local' || rawId === 'agy') {
          sendJson(res, 400, { error: 'Provider ID is required and cannot be "local" or "agy"' });
          return;
        }
        const kind = (typeof body.kind === 'string' ? body.kind : 'openai-compatible') as ProviderKind;
        const current = loadConfigStrict(options.configPath);
        const existing = current.providers[rawId];

        const submittedBase = typeof body.baseURL === 'string' ? body.baseURL.trim().replace(/\/+$/, '') : '';
        const submittedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';

        let finalBase: string | undefined = submittedBase || existing?.baseURL || defaultBaseUrlForKind(kind);

        if (isCanonicalLockedKind(kind)) {
          const canonical = CANONICAL_PROVIDER_URLS[kind]!;
          if (submittedBase && submittedBase !== canonical) {
            sendJson(res, 400, { error: `Base URL for "${kind}" cannot be overridden (locked to ${canonical})` });
            return;
          }
          finalBase = canonical;
        } else if (existing && submittedBase && existing.baseURL && submittedBase !== existing.baseURL && !submittedKey) {
          sendJson(res, 400, { error: 'Changing baseURL on an existing provider requires re-entering apiKey' });
          return;
        }

        const finalKey = submittedKey || existing?.apiKey;
        const activeModel = typeof body.activeModel === 'string' ? body.activeModel.trim() : '';
        const nextProvider: StandardProviderConfig = {
          kind,
          name: (typeof body.name === 'string' && body.name.trim()) || existing?.name || rawId,
          ...(finalBase ? { baseURL: finalBase } : {}),
          ...(finalKey ? { apiKey: finalKey } : {}),
          ...(existing?.headers ? { headers: existing.headers } : {}),
          ...(activeModel
            ? { models: { ...(existing?.models ?? {}), [activeModel]: { name: activeModel } } }
            : existing?.models
              ? { models: existing.models }
              : {}),
        };

        const activate = body.activate === true;
        const updated = mergeConfig(current, {
          providers: { ...current.providers, [rawId]: nextProvider },
          ...(activate
            ? {
                activeProvider: rawId,
                ...(activeModel ? { activeModel } : {}),
              }
            : {}),
        });
        saveConfig(updated, options.configPath);
        sendJson(res, 200, { ok: true, id: rawId });
        return;
      }

      if (method === 'DELETE' && pathname.startsWith('/api/provider/')) {
        const targetId = decodeURIComponent(pathname.slice('/api/provider/'.length));
        const current = loadConfigStrict(options.configPath);
        if (!(targetId in current.providers)) {
          sendJson(res, 404, { error: `Provider "${targetId}" not found` });
          return;
        }
        const rest = { ...current.providers };
        delete rest[targetId];
        const next = mergeConfig(current, {
          providers: rest,
          ...(current.activeProvider === targetId ? { activeProvider: 'local', activeModel: 'bm25f', mode: 'hint' } : {}),
        });
        saveConfig(next, options.configPath);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'POST' && pathname === '/api/import-opencode') {
        const body = await readJsonBody(req);
        const payload = body.payload as { readonly provider?: Readonly<Record<string, OpenCodeProviderConfig>> };
        const activateFirst = body.activateFirst === true;
        const result = importOpenCodeProvidersFromObject(payload, {
          configPath: options.configPath,
          activateFirst,
        });
        sendJson(res, 200, { ok: true, importedIds: result.importedIds });
        return;
      }

      if (method === 'POST' && pathname === '/api/trust-workspace') {
        const body = await readJsonBody(req);
        const dir = typeof body.dir === 'string' ? body.dir.trim() : '';
        if (!dir) {
          sendJson(res, 400, { error: 'Missing "dir"' });
          return;
        }
        const resTrust = trustWorkspace(dir, options.configPath);
        sendJson(res, 200, { ok: true, canonicalPath: resTrust.canonicalPath });
        return;
      }

      if (method === 'POST' && pathname === '/api/untrust-workspace') {
        const body = await readJsonBody(req);
        const dir = typeof body.dir === 'string' ? body.dir.trim() : '';
        if (!dir) {
          sendJson(res, 400, { error: 'Missing "dir"' });
          return;
        }
        const resUntrust = untrustWorkspace(dir, options.configPath);
        sendJson(res, 200, { ok: true, canonicalPath: resUntrust.canonicalPath });
        return;
      }

      if (method === 'POST' && pathname === '/api/test-prompt') {
        const body = await readJsonBody(req);
        const prompt = typeof body.prompt === 'string' ? body.prompt : '';
        const disableLlm = body.disableLlm !== false;
        const config = loadConfigStrict(options.configPath);
        const index = loadOrBuildSkillIndex({
          homeDir: options.homeDir,
          trustedWorkspaces: config.trustedWorkspaces,
        });
        const result = await orchestratePrompt(prompt, config, index, { disableLlm });
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, bindHost, () => {
      server.removeListener('error', reject);
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        actualPort = addr.port;
      }
      resolve();
    });
  });

  const idleMinutes = options.idleTimeoutMinutes ?? 30;
  const idleTimer = setInterval(() => {
    if (Date.now() - lastActivityMs > idleMinutes * 60 * 1000) {
      server.close();
      clearInterval(idleTimer);
    }
  }, 60_000);
  idleTimer.unref();

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      clearInterval(idleTimer);
      server.close(() => resolve());
    });

  const getLoginUrl = (): string => {
    const ticket = issueTicket();
    const displayHost = bindHost === '0.0.0.0' ? '127.0.0.1' : bindHost;
    return `http://${displayHost}:${actualPort}/#ticket=${ticket}`;
  };

  return {
    server,
    host: bindHost,
    port: actualPort,
    instanceId,
    issueTicket,
    getLoginUrl,
    close,
  };
}
