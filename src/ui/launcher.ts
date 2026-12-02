import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { DEFAULT_CONFIG_DIR } from '../config/store.js';

export const UI_DAEMON_FILE = join(DEFAULT_CONFIG_DIR, 'ui-daemon.json');

export interface UiDaemonRecord {
  readonly pid: number;
  readonly host: string;
  readonly port: number;
  readonly instanceId: string;
  readonly startedAt: string;
}

export function readUiDaemonRecord(filePath = UI_DAEMON_FILE): UiDaemonRecord | null {
  if (!existsSync(filePath)) return null;
  try {
    if (lstatSync(filePath).isSymbolicLink()) return null;
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<UiDaemonRecord>;
    if (
      typeof parsed.pid === 'number' &&
      typeof parsed.port === 'number' &&
      typeof parsed.host === 'string' &&
      typeof parsed.instanceId === 'string'
    ) {
      return parsed as UiDaemonRecord;
    }
  } catch {
    // Ignore corrupt daemon file
  }
  return null;
}

export function writeUiDaemonRecord(record: UiDaemonRecord, filePath = UI_DAEMON_FILE): void {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(tmp, 0o600);
  } catch {
    // Non-POSIX
  }
  renameSync(tmp, filePath);
}

export function clearUiDaemonRecord(filePath = UI_DAEMON_FILE): void {
  try {
    if (existsSync(filePath) && !lstatSync(filePath).isSymbolicLink()) {
      unlinkSync(filePath);
    }
  } catch {
    // Ignore
  }
}

export function probeUiHealth(
  host: string,
  port: number,
  timeoutMs = 800,
): Promise<{ readonly ok: boolean; readonly instanceId?: string; readonly version?: string }> {
  const probeHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  return new Promise((resolve) => {
    const req = httpRequest(
      { host: probeHost, port, path: '/api/health', method: 'GET', timeout: timeoutMs },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              ok?: boolean;
              instanceId?: string;
              version?: string;
            };
            resolve({ ok: Boolean(data.ok), instanceId: data.instanceId, version: data.version });
          } catch {
            resolve({ ok: false });
          }
        });
      },
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false });
    });
    req.on('error', () => resolve({ ok: false }));
    req.end();
  });
}

export async function isVerifiedDaemonRunning(filePath = UI_DAEMON_FILE): Promise<UiDaemonRecord | null> {
  const rec = readUiDaemonRecord(filePath);
  if (!rec) return null;
  const health = await probeUiHealth(rec.host, rec.port);
  if (health.ok && health.instanceId === rec.instanceId) {
    return rec;
  }
  return null;
}

export function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

export function detectSshSession(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY);
}

export function openBrowserBestEffort(url: string): boolean {
  try {
    const platform = process.platform;
    const cmd = platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
    const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  } catch {
    return false;
  }
}
