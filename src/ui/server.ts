import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installAntigravityPlugin } from '../adapters/antigravity.js';
import { installClaudeCodeHooks, installCursorHooks } from '../adapters/claude-cursor.js';
import {
  detectInstalledHosts,
  installUniversalMcpHost,
  type SupportedHost,
} from '../adapters/universal-mcp.js';
import {
  defaultBaseUrlForKind,
  detectProviderKind,
  ensureUiAccessToken,
  getConfigPath,
  isValidMode,
  listConfiguredProviderIds,
  loadConfig,
  maskSecret,
  mergeConfig,
  resolveProvider,
  saveConfig,
} from '../config/store.js';
import type { OpenCodeProviderConfig, OrchestratorConfig, ProviderKind } from '../config/types.js';
import { matchCandidates } from '../core/matcher.js';
import { formatSystemInstruction, formatUserCardMarkdown, orchestratePrompt } from '../core/rewriter.js';
import { buildSkillIndex, loadOrBuildSkillIndex } from '../indexer/scanner.js';
import { discoverModels, discoverModelsFromProvider } from '../providers/discovery.js';
import { renderAuthGateHtml, renderDashboardHtml } from './template.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const bundleMtimeMs = (() => {
  try {
    return Math.floor(statSync(fileURLToPath(import.meta.url)).mtimeMs);
  } catch {
    return 0;
  }
})();

export interface UiServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly configPath?: string;
  readonly accessToken?: string;
  readonly logoPath?: string;
  readonly distDir?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface RunningUiServer {
  readonly server: Server;
  readonly url: string;
  readonly port: number;
  readonly csrfToken: string;
  readonly close: () => Promise<void>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage, maxBytes = 512 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Request payload too large');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function isLocalHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(hostHeader.trim());
}

function extractHostName(hostHeader: string | undefined): string {
  if (!hostHeader) return '';
  const trimmed = hostHeader.trim();
  if (trimmed.startsWith('[')) {
    const endIdx = trimmed.indexOf(']');
    return endIdx !== -1 ? trimmed.slice(0, endIdx + 1).toLowerCase() : trimmed.toLowerCase();
  }
  return trimmed.replace(/:\d+$/, '').toLowerCase();
}

function isLoopbackRemoteAddr(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function safeTokenEquals(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function computeSessionCookie(secret: string): string {
  return createHmac('sha256', secret).update('skill-orchestrator-ui-v1').digest('hex');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function isAllowedHostHeader(
  hostHeader: string | undefined,
  bindHost: string,
  configPath?: string,
): boolean {
  if (isLocalHostHeader(hostHeader)) return true;
  if (bindHost === '127.0.0.1' || bindHost === 'localhost') {
    return false;
  }
  const hostname = extractHostName(hostHeader);
  if (!hostname) return false;
  if (hostname === bindHost.toLowerCase()) return true;

  const ifaces = networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.address.toLowerCase() === hostname) {
        return true;
      }
    }
  }

  const pubUrl = loadConfig(configPath).uiPublicUrl;
  if (pubUrl) {
    try {
      const parsed = new URL(pubUrl);
      if (parsed.hostname.toLowerCase() === hostname) {
        return true;
      }
    } catch {
      // Ignore invalid configured public URL
    }
  }
  return false;
}

function resolveLogoFile(customPath?: string): string | undefined {
  const candidates = [
    customPath,
    resolve(__dirname, '..', 'assets', 'logo.png'),
    resolve(__dirname, '..', '..', 'assets', 'logo.png'),
  ].filter((p): p is string => Boolean(p));
  return candidates.find((p) => existsSync(p));
}

function buildSafeState(configPath?: string, securityMode: 'localhost' | 'remote-token' = 'localhost'): Record<string, unknown> {
  const config = loadConfig(configPath);
  const index = loadOrBuildSkillIndex();
  const providerIds = listConfiguredProviderIds(config);

  const providers = providerIds.map((id) => {
    const resolved = resolveProvider(config, id);
    return {
      id: resolved.id,
      name: resolved.name,
      kind: resolved.kind,
      baseURL: resolved.baseURL || '',
      hasKey: Boolean(resolved.apiKey),
      maskedKey: resolved.kind === 'agy' ? '(zero-key via agy)' : maskSecret(resolved.apiKey),
      declaredModels: resolved.declaredModels.map((m) => m.id),
    };
  });

  return {
    configPath: getConfigPath(configPath),
    securityMode,
    config: {
      mode: config.mode,
      activeProvider: config.activeProvider,
      activeModel: config.activeModel,
      stopGate: config.stopGate,
      showUserCard: config.showUserCard,
      timeoutMs: config.timeoutMs,
    },
    providers,
    hosts: detectInstalledHosts(),
    indexStats: {
      skills: index.skills.length,
      plugins: index.plugins.length,
      subagents: index.subagents.length,
      builtAt: index.builtAt,
    },
  };
}

export async function startUiServer(options: UiServerOptions = {}): Promise<RunningUiServer> {
  const bindHost = options.host || '127.0.0.1';
  const requestedPort = options.port ?? 4789;
  const csrfToken = randomBytes(24).toString('hex');
  const html = renderDashboardHtml(csrfToken);
  const authGateHtml = renderAuthGateHtml();
  const distDir = options.distDir || __dirname;
  let boundPort = requestedPort;
  const isLocalOnly = bindHost === '127.0.0.1' || bindHost === 'localhost';
  const remoteAccessToken =
    options.accessToken || (isLocalOnly ? undefined : ensureUiAccessToken(options.configPath));
  const expectedCookie = remoteAccessToken ? computeSessionCookie(remoteAccessToken) : '';
  const securityMode: 'localhost' | 'remote-token' = remoteAccessToken ? 'remote-token' : 'localhost';
  const authRateMap = new Map<string, { count: number; resetAt: number }>();

  const server = createServer((req, res) => {
    void (async () => {
      try {
        if (!isAllowedHostHeader(req.headers.host, bindHost, options.configPath)) {
          sendJson(res, 403, { error: 'Forbidden host header' });
          return;
        }

        const parsedUrl = new URL(req.url || '/', `http://${bindHost}`);
        const pathname = parsedUrl.pathname;
        const method = (req.method || 'GET').toUpperCase();
        const isLoopbackLocal =
          isLoopbackRemoteAddr(req.socket.remoteAddress) && isLocalHostHeader(req.headers.host);

        if (method === 'GET' && pathname === '/api/health') {
          if (isLoopbackLocal) {
            sendJson(res, 200, {
              ok: true,
              service: 'skill-orchestrator-ui',
              pid: process.pid,
              port: boundPort,
              bindHost,
              bundleMtimeMs,
            });
          } else {
            sendJson(res, 200, {
              ok: true,
              service: 'skill-orchestrator-ui',
            });
          }
          return;
        }

        if (method === 'GET' && pathname === '/assets/logo.png') {
          const logoFile = resolveLogoFile(options.logoPath);
          if (!logoFile) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=3600' });
          res.end(readFileSync(logoFile));
          return;
        }

        if (remoteAccessToken && method === 'GET' && pathname === '/') {
          const queryToken = (parsedUrl.searchParams.get('token') || '').trim();
          if (queryToken && safeTokenEquals(queryToken, remoteAccessToken)) {
            res.writeHead(302, {
              'Set-Cookie': `orch_session=${expectedCookie}; HttpOnly; Path=/; Max-Age=2592000; SameSite=Lax`,
              Location: '/',
              'Cache-Control': 'no-store',
            });
            res.end();
            return;
          }
        }

        if (remoteAccessToken && method === 'POST' && pathname === '/api/auth') {
          const clientKey = req.socket.remoteAddress || 'unknown';
          const now = Date.now();
          const entry = authRateMap.get(clientKey);
          if (entry && now < entry.resetAt && entry.count >= 10) {
            sendJson(res, 429, { error: 'Слишком много попыток входа — повторите через минуту' });
            return;
          }
          const body = await readJsonBody(req);
          const provided = typeof body.token === 'string' ? body.token.trim() : '';
          if (safeTokenEquals(provided, remoteAccessToken)) {
            authRateMap.delete(clientKey);
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Set-Cookie': `orch_session=${expectedCookie}; HttpOnly; Path=/; Max-Age=2592000; SameSite=Lax`,
              'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify({ ok: true }));
            return;
          }
          const nextCount = entry && now < entry.resetAt ? entry.count + 1 : 1;
          authRateMap.set(clientKey, {
            count: nextCount,
            resetAt: entry && now < entry.resetAt ? entry.resetAt : now + 60_000,
          });
          sendJson(res, 401, { error: 'Неверный токен доступа' });
          return;
        }

        let isAuthed = !remoteAccessToken || isLoopbackLocal;
        if (!isAuthed && remoteAccessToken) {
          const cookies = parseCookies(req.headers.cookie);
          const cookieVal = cookies.orch_session || '';
          const authHeader = String(req.headers.authorization || '');
          const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
          isAuthed =
            safeTokenEquals(cookieVal, expectedCookie) ||
            safeTokenEquals(bearerToken, remoteAccessToken);
        }

        if (!isAuthed) {
          if (method === 'GET' && pathname === '/') {
            res.writeHead(200, {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
            });
            res.end(authGateHtml);
            return;
          }
          sendJson(res, 401, { error: 'Unauthorized: valid access token required' });
          return;
        }

        if (method === 'GET' && pathname === '/') {
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(html);
          return;
        }

        if (method === 'GET' && pathname === '/api/state') {
          sendJson(res, 200, buildSafeState(options.configPath, securityMode));
          return;
        }

        if (method === 'GET' && pathname === '/api/skills') {
          const q = (parsedUrl.searchParams.get('q') || '').trim();
          const index = loadOrBuildSkillIndex();
          if (!q) {
            sendJson(res, 200, {
              skills: index.skills.slice(0, 30).map((s) => ({
                name: s.name,
                source: s.source,
                description: s.description,
                path: s.path,
              })),
            });
            return;
          }
          const matched = matchCandidates(q, index, { maxSkills: 25 });
          sendJson(res, 200, {
            skills: matched.skills.map((m) => ({
              name: m.item.name,
              source: m.item.source,
              description: m.item.description,
              path: m.item.path,
              score: m.score,
            })),
          });
          return;
        }

        if (method === 'POST' || method === 'DELETE') {
          const tokenHeader = String(req.headers['x-orch-token'] || '');
          if (tokenHeader !== csrfToken) {
            sendJson(res, 403, { error: 'Invalid or missing CSRF token' });
            return;
          }
        }

        if (method === 'POST' && pathname === '/api/discover-models') {
          const body = await readJsonBody(req);
          const config = loadConfig(options.configPath);
          const providerId = typeof body.providerId === 'string' && body.providerId.trim() ? body.providerId.trim() : undefined;
          const apiKey = typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : undefined;
          const baseURL = typeof body.baseURL === 'string' && body.baseURL.trim() ? body.baseURL.trim() : undefined;
          const kind = typeof body.kind === 'string' && body.kind.trim() ? (body.kind.trim() as ProviderKind) : undefined;

          const result =
            !apiKey && !baseURL && providerId
              ? await discoverModelsFromProvider(resolveProvider(config, providerId), {
                  fetchImpl: options.fetchImpl,
                })
              : await discoverModels({
                  providerId,
                  kind,
                  apiKey,
                  baseURL,
                  fetchImpl: options.fetchImpl,
                });

          sendJson(res, 200, result);
          return;
        }

        if (method === 'POST' && pathname === '/api/provider') {
          const body = await readJsonBody(req);
          const current = loadConfig(options.configPath);
          const rawKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
          const rawUrl = typeof body.baseURL === 'string' ? body.baseURL.trim().replace(/\/+$/, '') : '';
          const kind: ProviderKind =
            typeof body.kind === 'string' && body.kind.trim()
              ? (body.kind.trim() as ProviderKind)
              : detectProviderKind(rawKey, rawUrl);

          const id =
            typeof body.id === 'string' && body.id.trim()
              ? body.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-')
              : kind;
          const displayName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : id;
          const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined;
          const setActive = body.setActive !== false;

          const nextProviders = { ...current.providers };
          const nextCustom = { ...(current.provider ?? {}) };

          if (id !== 'agy') {
            if (kind === 'openai-compatible' || rawUrl) {
              const existing = nextCustom[id];
              const existingModels = existing?.models ?? {};
              const finalApiKey = rawKey || existing?.options?.apiKey;
              nextCustom[id] = {
                npm: '@ai-sdk/openai-compatible',
                name: displayName,
                options: {
                  baseURL: rawUrl || existing?.options?.baseURL || defaultBaseUrlForKind(kind),
                  ...(finalApiKey ? { apiKey: finalApiKey } : {}),
                },
                models: model ? { ...existingModels, [model]: { name: model } } : existingModels,
              };
            } else {
              const existing = nextProviders[id];
              const finalApiKey = rawKey || existing?.apiKey;
              nextProviders[id] = {
                kind,
                name: displayName,
                baseURL: rawUrl || existing?.baseURL || defaultBaseUrlForKind(kind),
                ...(finalApiKey ? { apiKey: finalApiKey } : {}),
              };
            }
          }

          const patch: Partial<OrchestratorConfig> = {
            providers: nextProviders,
            provider: nextCustom,
            ...(setActive
              ? {
                  activeProvider: id,
                  activeModel: model || (id === 'agy' ? 'gemini-4-hydrogen-low' : current.activeModel),
                }
              : {}),
          };
          const updated = mergeConfig(current, patch);
          saveConfig(updated, options.configPath);
          sendJson(res, 200, {
            ok: true,
            activeProvider: updated.activeProvider,
            activeModel: updated.activeModel,
          });
          return;
        }

        if (method === 'DELETE' && pathname === '/api/provider') {
          const body = await readJsonBody(req);
          const id = typeof body.id === 'string' ? body.id.trim() : '';
          if (!id || id === 'agy') {
            sendJson(res, 400, { error: 'Cannot delete built-in agy provider' });
            return;
          }
          const current = loadConfig(options.configPath);
          const nextProviders = { ...current.providers };
          const nextCustom = { ...(current.provider ?? {}) };
          delete nextProviders[id];
          delete nextCustom[id];

          const updated: OrchestratorConfig = {
            ...current,
            providers: nextProviders,
            provider: nextCustom,
            ...(current.activeProvider === id
              ? { activeProvider: 'agy', activeModel: 'gemini-4-hydrogen-low' }
              : {}),
          };
          saveConfig(updated, options.configPath);
          sendJson(res, 200, { ok: true });
          return;
        }

        if (method === 'POST' && pathname === '/api/import-opencode-json') {
          const body = await readJsonBody(req);
          const rawJson = typeof body.rawJson === 'string' ? body.rawJson : '';
          const parsed = JSON.parse(rawJson) as {
            readonly provider?: Readonly<Record<string, OpenCodeProviderConfig>>;
          };
          if (!parsed.provider || typeof parsed.provider !== 'object' || Object.keys(parsed.provider).length === 0) {
            sendJson(res, 400, { error: 'JSON must contain a non-empty "provider" object' });
            return;
          }
          const current = loadConfig(options.configPath);
          const importedIds = Object.keys(parsed.provider);
          const firstId = importedIds[0]!;
          const firstModels = Object.keys(parsed.provider[firstId]?.models ?? {});
          const updated = mergeConfig(current, {
            provider: {
              ...(current.provider ?? {}),
              ...parsed.provider,
            },
            activeProvider: firstId,
            activeModel: firstModels[0] || current.activeModel,
          });
          saveConfig(updated, options.configPath);
          sendJson(res, 200, { ok: true, importedIds, activeProvider: updated.activeProvider, activeModel: updated.activeModel });
          return;
        }

        if (method === 'POST' && pathname === '/api/settings') {
          const body = await readJsonBody(req);
          const current = loadConfig(options.configPath);
          const patch: Record<string, unknown> = {};
          if (typeof body.mode === 'string' && isValidMode(body.mode)) patch.mode = body.mode;
          if (typeof body.stopGate === 'boolean') patch.stopGate = body.stopGate;
          if (typeof body.showUserCard === 'boolean') patch.showUserCard = body.showUserCard;
          if (typeof body.timeoutMs === 'number' && body.timeoutMs >= 2000 && body.timeoutMs <= 60000) {
            patch.timeoutMs = Math.floor(body.timeoutMs);
          }
          if (typeof body.activeProvider === 'string' && body.activeProvider.trim()) {
            patch.activeProvider = body.activeProvider.trim();
          }
          if (typeof body.activeModel === 'string' && body.activeModel.trim()) {
            patch.activeModel = body.activeModel.trim();
          }
          const updated = mergeConfig(current, patch as Partial<OrchestratorConfig>);
          saveConfig(updated, options.configPath);
          sendJson(res, 200, { ok: true, config: buildSafeState(options.configPath).config });
          return;
        }

        if (method === 'POST' && pathname === '/api/install-host') {
          const body = await readJsonBody(req);
          const host = String(body.host || '') as SupportedHost;
          const hookPath = join(distDir, 'hook.js');
          const mcpPath = join(distDir, 'mcp.js');
          let message = '';
          if (host === 'antigravity') {
            const resInst = installAntigravityPlugin({
              hookScriptPath: hookPath,
              mcpScriptPath: mcpPath,
              logoSourcePath: resolveLogoFile(options.logoPath),
            });
            message = `Установлен плагин Antigravity: ${resInst.pluginDir}`;
          } else if (host === 'claude-code') {
            message = `Подключены хуки Claude Code: ${installClaudeCodeHooks({ hookScriptPath: hookPath })}`;
          } else if (host === 'cursor') {
            message = `Подключены хуки Cursor: ${installCursorHooks({ hookScriptPath: hookPath })}`;
          } else if (['opencode', 'vscode', 'cline', 'roo', 'codex'].includes(host)) {
            const r = installUniversalMcpHost({
              host: host as 'opencode' | 'vscode' | 'cline' | 'roo' | 'codex',
              mcpScriptPath: mcpPath,
            });
            message = `Подключён MCP (${r.configFiles.join(', ')}) и правило (${r.ruleFile})`;
          } else {
            sendJson(res, 400, { error: `Unknown host "${host}"` });
            return;
          }
          sendJson(res, 200, { ok: true, message });
          return;
        }

        if (method === 'POST' && pathname === '/api/reindex') {
          const idx = buildSkillIndex({ forceRebuild: true });
          sendJson(res, 200, { ok: true, skills: idx.skills.length, plugins: idx.plugins.length, subagents: idx.subagents.length });
          return;
        }

        if (method === 'POST' && pathname === '/api/test-prompt') {
          const body = await readJsonBody(req);
          const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
          if (!prompt) {
            sendJson(res, 400, { error: 'Prompt is required' });
            return;
          }
          const attachments = Array.isArray(body.attachments) ? body.attachments.map(String) : [];
          const disableLlm = Boolean(body.disableLlm);
          const config = loadConfig(options.configPath);
          const index = loadOrBuildSkillIndex();
          const result = await orchestratePrompt({
            prompt,
            attachments,
            config,
            index,
            disableLlm,
            fetchImpl: options.fetchImpl,
          });
          sendJson(res, 200, {
            result,
            userCard: formatUserCardMarkdown(result, config),
            systemInstruction: formatSystemInstruction(prompt, result, config),
          });
          return;
        }

        sendJson(res, 404, { error: 'Not found' });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    })();
  });

  const listenOn = (port: number): Promise<number> =>
    new Promise((resolvePort, rejectPort) => {
      server.once('error', rejectPort);
      server.listen(port, bindHost, () => {
        server.off('error', rejectPort);
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolvePort(actualPort);
      });
    });

  try {
    boundPort = await listenOn(requestedPort);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE' && options.port === undefined) {
      boundPort = await listenOn(0);
    } else {
      throw err;
    }
  }

  return {
    server,
    url: `http://${bindHost}:${boundPort}`,
    port: boundPort,
    csrfToken,
    close: () =>
      new Promise<void>((resClose, rejClose) => {
        server.close((e) => (e ? rejClose(e) : resClose()));
      }),
  };
}
