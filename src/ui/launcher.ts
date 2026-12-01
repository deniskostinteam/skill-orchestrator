import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_UI_HOST = '127.0.0.1';
export const DEFAULT_UI_PORT = 4789;
export const DEFAULT_UI_URL = `http://${DEFAULT_UI_HOST}:${DEFAULT_UI_PORT}`;

const LOCALHOST_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/?$/i;

export interface UiHealthInfo {
  readonly ok: boolean;
  readonly service: string;
  readonly pid: number;
  readonly port: number;
  readonly bundleMtimeMs: number;
}

export interface EnsureUiDaemonOptions {
  readonly port?: number;
  readonly cliScriptPath?: string;
  readonly restartIfStale?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export interface UiDaemonStatus {
  readonly url: string;
  readonly port: number;
  readonly pid?: number;
  readonly startedNow: boolean;
  readonly running: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  const url = `http://${DEFAULT_UI_HOST}:${port}`;
  const fetchImpl = options.fetchImpl ?? fetch;
  const cliScriptPath = options.cliScriptPath ?? resolveDefaultCliPath();
  const cliMtimeMs = existsSync(cliScriptPath) ? Math.floor(statSync(cliScriptPath).mtimeMs) : 0;

  const existing = await probeUiHealth(port, fetchImpl);
  if (existing) {
    const isStale =
      options.restartIfStale !== false &&
      cliMtimeMs > 0 &&
      existing.bundleMtimeMs > 0 &&
      cliMtimeMs > existing.bundleMtimeMs + 1000 &&
      existing.pid !== process.pid;

    if (!isStale) {
      return {
        url,
        port,
        pid: existing.pid || undefined,
        startedNow: false,
        running: true,
      };
    }
    await stopExistingUiDaemonIfAny(port, fetchImpl);
  }

  if (!existsSync(cliScriptPath)) {
    return { url, port, startedNow: false, running: false };
  }

  const child = spawn(process.execPath, [cliScriptPath, 'ui', '--port', String(port), '--foreground'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      SKILL_ORCHESTRATOR_DAEMON: '1',
    },
  });
  child.on('error', () => {});
  child.unref();

  for (let i = 0; i < 20; i++) {
    await sleep(125);
    const ready = await probeUiHealth(port, fetchImpl);
    if (ready) {
      return {
        url,
        port,
        pid: ready.pid || child.pid,
        startedNow: true,
        running: true,
      };
    }
  }

  return {
    url,
    port,
    pid: child.pid,
    startedNow: true,
    running: false,
  };
}

export function openBrowserUrl(url: string): boolean {
  if (!LOCALHOST_URL_RE.test(url)) {
    throw new Error('Refusing to open non-localhost URL');
  }
  if (process.env.SKILL_ORCHESTRATOR_NO_BROWSER === '1') {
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
