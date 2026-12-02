import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureUiAccessToken, loadConfig } from '../config/store.js';

export const DEFAULT_UI_HOST = '127.0.0.1';
export const DEFAULT_UI_PORT = 4789;
export const DEFAULT_UI_URL = `http://${DEFAULT_UI_HOST}:${DEFAULT_UI_PORT}`;

const LOCALHOST_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/?$/i;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IGNORED_IFACE_RE = /^(lo|docker|br-|veth|virbr|amn|cni|flannel|kube)/i;

export interface UiHealthInfo {
  readonly ok: boolean;
  readonly service: string;
  readonly pid: number;
  readonly port: number;
  readonly bindHost?: string;
  readonly bundleMtimeMs: number;
}

export interface UiEndpointInfo {
  readonly bindHost: string;
  readonly port: number;
  readonly localUrl: string;
  readonly displayUrl: string;
  readonly browserUrl: string;
  readonly isRemote: boolean;
  readonly accessToken?: string;
}

export interface EnsureUiDaemonOptions {
  readonly port?: number;
  readonly host?: string;
  readonly configPath?: string;
  readonly cliScriptPath?: string;
  readonly restartIfStale?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export interface UiDaemonStatus {
  readonly url: string;
  readonly displayUrl: string;
  readonly browserUrl: string;
  readonly isRemote: boolean;
  readonly bindHost: string;
  readonly port: number;
  readonly pid?: number;
  readonly startedNow: boolean;
  readonly running: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isValidIpv4(ip: string): boolean {
  const m = ip.match(IPV4_RE);
  if (!m) return false;
  return m.slice(1).every((part) => {
    const n = Number(part);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  const a = parts[0] ?? 0;
  const b = parts[1] ?? 0;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function detectServerExternalHost(env: NodeJS.ProcessEnv = process.env): string | null {
  const sshConn = (env.SSH_CONNECTION || '').trim();
  if (sshConn) {
    const tokens = sshConn.split(/\s+/);
    const serverIp = (tokens[2] || '').replace(/^::ffff:/i, '');
    if (isValidIpv4(serverIp) && !serverIp.startsWith('127.') && serverIp !== '0.0.0.0') {
      return serverIp;
    }
  }

  const ifaces = networkInterfaces();
  const publicCandidates: string[] = [];
  const privateCandidates: string[] = [];

  for (const [ifaceName, entries] of Object.entries(ifaces)) {
    if (!entries || IGNORED_IFACE_RE.test(ifaceName)) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const addr = entry.address;
      if (!isValidIpv4(addr) || addr.startsWith('127.') || addr.startsWith('169.254.')) continue;
      if (!isPrivateOrReservedIpv4(addr)) {
        publicCandidates.push(addr);
      } else {
        privateCandidates.push(addr);
      }
    }
  }

  return publicCandidates[0] ?? privateCandidates[0] ?? null;
}

export function isRemoteServerEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY) {
    return true;
  }
  if (process.platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
    return detectServerExternalHost(env) !== null;
  }
  return false;
}

export function resolveUiEndpointInfo(options?: {
  readonly port?: number;
  readonly configPath?: string;
  readonly env?: NodeJS.ProcessEnv;
}): UiEndpointInfo {
  const env = options?.env ?? process.env;
  const port = options?.port ?? DEFAULT_UI_PORT;
  const localUrl = `http://${DEFAULT_UI_HOST}:${port}`;
  const cfg = loadConfig(options?.configPath);

  const bindHost =
    cfg.uiBindHost === '127.0.0.1'
      ? '127.0.0.1'
      : cfg.uiBindHost === '0.0.0.0'
        ? '0.0.0.0'
        : isRemoteServerEnvironment(env)
          ? '0.0.0.0'
          : '127.0.0.1';

  if (bindHost === '0.0.0.0' || Boolean(cfg.uiPublicUrl)) {
    const accessToken = ensureUiAccessToken(options?.configPath);
    const extHost = detectServerExternalHost(env) || '127.0.0.1';
    const displayUrl = cfg.uiPublicUrl
      ? cfg.uiPublicUrl.trim().replace(/\/+$/, '')
      : `http://${extHost}:${port}`;
    const isRemote = extHost !== '127.0.0.1' || Boolean(cfg.uiPublicUrl);
    const browserUrl = `${displayUrl}/?token=${encodeURIComponent(accessToken)}`;
    return {
      bindHost: '0.0.0.0',
      port,
      localUrl,
      displayUrl,
      browserUrl,
      isRemote,
      accessToken,
    };
  }

  return {
    bindHost: '127.0.0.1',
    port,
    localUrl,
    displayUrl: localUrl,
    browserUrl: localUrl,
    isRemote: false,
  };
}

function resolveDefaultCliPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const sameDir = join(here, 'cli.js');
  if (existsSync(sameDir)) {
    return sameDir;
  }
  return join(here, '..', '..', 'dist', 'cli.js');
}

export async function probeUiHealth(
  port = DEFAULT_UI_PORT,
  fetchImpl: typeof fetch = fetch,
): Promise<UiHealthInfo | null> {
  try {
    const res = await fetchImpl(`http://${DEFAULT_UI_HOST}:${port}/api/health`, {
      signal: AbortSignal.timeout(450),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<UiHealthInfo>;
    if (data.ok === true && data.service === 'skill-orchestrator-ui') {
      return {
        ok: true,
        service: data.service,
        pid: typeof data.pid === 'number' ? data.pid : 0,
        port: typeof data.port === 'number' ? data.port : port,
        bindHost: typeof data.bindHost === 'string' ? data.bindHost : undefined,
        bundleMtimeMs: typeof data.bundleMtimeMs === 'number' ? data.bundleMtimeMs : 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function stopExistingUiDaemonIfAny(
  port = DEFAULT_UI_PORT,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const health = await probeUiHealth(port, fetchImpl);
  if (!health || health.pid <= 0 || health.pid === process.pid) {
    return false;
  }
  try {
    process.kill(health.pid, 'SIGTERM');
  } catch {
    return false;
  }
  for (let i = 0; i < 7; i++) {
    await sleep(100);
    const stillUp = await probeUiHealth(port, fetchImpl);
    if (!stillUp) {
      return true;
    }
  }
  return true;
}

export async function ensureUiDaemonRunning(options: EnsureUiDaemonOptions = {}): Promise<UiDaemonStatus> {
  const port = options.port ?? DEFAULT_UI_PORT;
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = resolveUiEndpointInfo({ port, configPath: options.configPath });
  const desiredHost = options.host ?? endpoint.bindHost;
  const cliScriptPath = options.cliScriptPath ?? resolveDefaultCliPath();
  const cliMtimeMs = existsSync(cliScriptPath) ? Math.floor(statSync(cliScriptPath).mtimeMs) : 0;

  const existing = await probeUiHealth(port, fetchImpl);
  if (existing) {
    const isStaleBundle =
      options.restartIfStale !== false &&
      cliMtimeMs > 0 &&
      existing.bundleMtimeMs > 0 &&
      cliMtimeMs > existing.bundleMtimeMs + 1000 &&
      existing.pid !== process.pid;
    const isWrongBindHost =
      existing.pid !== process.pid &&
      Boolean(existing.bindHost !== desiredHost);

    if (!isStaleBundle && !isWrongBindHost) {
      return {
        url: endpoint.localUrl,
        displayUrl: endpoint.displayUrl,
        browserUrl: endpoint.browserUrl,
        isRemote: endpoint.isRemote,
        bindHost: desiredHost,
        port,
        pid: existing.pid || undefined,
        startedNow: false,
        running: true,
      };
    }
    await stopExistingUiDaemonIfAny(port, fetchImpl);
  }

  if (!existsSync(cliScriptPath)) {
    return {
      url: endpoint.localUrl,
      displayUrl: endpoint.displayUrl,
      browserUrl: endpoint.browserUrl,
      isRemote: endpoint.isRemote,
      bindHost: desiredHost,
      port,
      startedNow: false,
      running: false,
    };
  }

  const child = spawn(
    process.execPath,
    [cliScriptPath, 'ui', '--port', String(port), '--host', desiredHost, '--foreground'],
    {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        SKILL_ORCHESTRATOR_DAEMON: '1',
      },
    },
  );
  child.on('error', () => {});
  child.unref();

  for (let i = 0; i < 20; i++) {
    await sleep(125);
    const ready = await probeUiHealth(port, fetchImpl);
    if (ready) {
      return {
        url: endpoint.localUrl,
        displayUrl: endpoint.displayUrl,
        browserUrl: endpoint.browserUrl,
        isRemote: endpoint.isRemote,
        bindHost: desiredHost,
        port,
        pid: ready.pid || child.pid,
        startedNow: true,
        running: true,
      };
    }
  }

  return {
    url: endpoint.localUrl,
    displayUrl: endpoint.displayUrl,
    browserUrl: endpoint.browserUrl,
    isRemote: endpoint.isRemote,
    bindHost: desiredHost,
    port,
    pid: child.pid,
    startedNow: true,
    running: false,
  };
}

export function openBrowserUrl(url: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!LOCALHOST_URL_RE.test(url)) {
    throw new Error('Refusing to open non-localhost URL');
  }
  if (env.SKILL_ORCHESTRATOR_NO_BROWSER === '1') {
    return false;
  }
  if (process.platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
    return false;
  }

  let child;
  if (process.platform === 'win32') {
    child = spawn('rundll32', ['url.dll,FileProtocolHandler', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
  } else if (process.platform === 'darwin') {
    child = spawn('open', [url], {
      detached: true,
      stdio: 'ignore',
    });
  } else {
    child = spawn('xdg-open', [url], {
      detached: true,
      stdio: 'ignore',
    });
  }
  child.on('error', () => {});
  child.unref();
  return true;
}
