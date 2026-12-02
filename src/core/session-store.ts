import { createHash, randomBytes } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_CACHE_DIR, DEFAULT_LOG_PATH } from '../config/store.js';

export const SESSIONS_DIR = join(DEFAULT_CACHE_DIR, 'sessions');
const MAX_SESSION_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface SessionState {
  readonly conversationId: string;
  readonly activeSkills: readonly string[];
  readonly suggestedSkills: readonly string[];
  readonly suggestedPlugins: readonly string[];
  readonly editedFiles: readonly string[];
  readonly editSeq: number;
  readonly verifySeq: number;
  readonly turnSeq: number;
  readonly lastStopGateTurnSeq: number;
  readonly lastAnalyzedOffset: number;
  readonly updatedAt: number;
}

function ensurePrivateDir(dirPath: string): void {
  mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dirPath, 0o700);
  } catch {
    // Non-POSIX filesystems ignore chmod
  }
}

export function getSessionStatePath(conversationId: string, sessionsDir = SESSIONS_DIR): string {
  const hash = createHash('sha256').update(conversationId || 'default').digest('hex').slice(0, 24);
  return join(sessionsDir, `session-${hash}.json`);
}

function assertNotSymlink(filePath: string): void {
  if (!existsSync(filePath)) return;
  const st = lstatSync(filePath);
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing to read or write symlink at ${filePath}`);
  }
}

export function loadSessionState(conversationId: string, sessionsDir = SESSIONS_DIR): SessionState {
  const p = getSessionStatePath(conversationId, sessionsDir);
  try {
    if (existsSync(p)) {
      assertNotSymlink(p);
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as Partial<SessionState>;
      return {
        conversationId,
        activeSkills: Array.isArray(parsed.activeSkills) ? parsed.activeSkills : [],
        suggestedSkills: Array.isArray(parsed.suggestedSkills) ? parsed.suggestedSkills : [],
        suggestedPlugins: Array.isArray(parsed.suggestedPlugins) ? parsed.suggestedPlugins : [],
        editedFiles: Array.isArray(parsed.editedFiles) ? parsed.editedFiles : [],
        editSeq: typeof parsed.editSeq === 'number' ? parsed.editSeq : 0,
        verifySeq: typeof parsed.verifySeq === 'number' ? parsed.verifySeq : 0,
        turnSeq: typeof parsed.turnSeq === 'number' ? parsed.turnSeq : 0,
        lastStopGateTurnSeq: typeof parsed.lastStopGateTurnSeq === 'number' ? parsed.lastStopGateTurnSeq : -1,
        lastAnalyzedOffset: typeof parsed.lastAnalyzedOffset === 'number' ? parsed.lastAnalyzedOffset : 0,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
  } catch {
    // Return clean state on unreadable or symlinked session file
  }
  return {
    conversationId,
    activeSkills: [],
    suggestedSkills: [],
    suggestedPlugins: [],
    editedFiles: [],
    editSeq: 0,
    verifySeq: 0,
    turnSeq: 0,
    lastStopGateTurnSeq: -1,
    lastAnalyzedOffset: 0,
    updatedAt: Date.now(),
  };
}

export function saveSessionState(state: SessionState, sessionsDir = SESSIONS_DIR): void {
  try {
    ensurePrivateDir(sessionsDir);
    const target = getSessionStatePath(state.conversationId, sessionsDir);
    assertNotSymlink(target);
    const tmp = `${target}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
    const next: SessionState = { ...state, updatedAt: Date.now() };
    writeFileSync(tmp, JSON.stringify(next), { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(tmp, 0o600);
    } catch {
      // Non-POSIX
    }
    renameSync(tmp, target);
  } catch {
    // Non-fatal
  }
}

export function pruneOldSessions(sessionsDir = SESSIONS_DIR, maxAgeMs = MAX_SESSION_AGE_MS): number {
  if (!existsSync(sessionsDir)) return 0;
  let removed = 0;
  const cutoff = Date.now() - maxAgeMs;
  try {
    for (const entry of readdirSync(sessionsDir)) {
      if (!entry.startsWith('session-') || !entry.endsWith('.json')) continue;
      const full = join(sessionsDir, entry);
      try {
        const st = lstatSync(full);
        if (st.isSymbolicLink()) continue;
        if (st.mtimeMs < cutoff) {
          unlinkSync(full);
          removed += 1;
        }
      } catch {
        // Ignore single entry errors
      }
    }
  } catch {
    // Ignore dir errors
  }
  return removed;
}

export function recordPromptRouting(
  conversationId: string,
  newActiveSkills: readonly string[],
  plugins: readonly string[] = [],
  sessionsDir = SESSIONS_DIR,
): { readonly state: SessionState; readonly cancelledSkills: readonly string[] } {
  const prev = loadSessionState(conversationId, sessionsDir);
  const newSet = new Set(newActiveSkills);
  const cancelledSkills = prev.activeSkills.filter((s) => !newSet.has(s));
  const next: SessionState = {
    ...prev,
    turnSeq: prev.turnSeq + 1,
    activeSkills: Array.from(newSet),
    suggestedSkills: Array.from(new Set([...prev.suggestedSkills, ...newActiveSkills])),
    suggestedPlugins: Array.from(new Set([...prev.suggestedPlugins, ...plugins])),
  };
  saveSessionState(next, sessionsDir);
  return { state: next, cancelledSkills };
}

export function recordCodeEdit(
  conversationId: string,
  files: readonly string[],
  sessionsDir = SESSIONS_DIR,
): SessionState {
  const prev = loadSessionState(conversationId, sessionsDir);
  const next: SessionState = {
    ...prev,
    editSeq: prev.editSeq + 1,
    editedFiles: Array.from(new Set([...prev.editedFiles, ...files])).slice(-50),
  };
  saveSessionState(next, sessionsDir);
  return next;
}

export function recordVerificationRun(
  conversationId: string,
  sessionsDir = SESSIONS_DIR,
): SessionState {
  const prev = loadSessionState(conversationId, sessionsDir);
  const next: SessionState = {
    ...prev,
    verifySeq: Math.max(prev.verifySeq + 1, prev.editSeq),
  };
  saveSessionState(next, sessionsDir);
  return next;
}

export interface DiagLogEntry {
  readonly ts?: string;
  readonly level: 'info' | 'warn' | 'error';
  readonly component: string;
  readonly event: string;
  readonly detail?: string;
}

export function appendDiagLog(entry: DiagLogEntry, logPath = DEFAULT_LOG_PATH): void {
  try {
    ensurePrivateDir(DEFAULT_CACHE_DIR);
    if (existsSync(logPath) && lstatSync(logPath).isSymbolicLink()) return;
    if (existsSync(logPath) && statSync(logPath).size > 2 * 1024 * 1024) {
      renameSync(logPath, `${logPath}.1`);
    }
    const line = JSON.stringify({
      ts: entry.ts ?? new Date().toISOString(),
      level: entry.level,
      component: entry.component,
      event: entry.event,
      ...(entry.detail ? { detail: entry.detail.slice(0, 400) } : {}),
    });
    appendFileSync(logPath, `${line}\n`, { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(logPath, 0o600);
    } catch {
      // Non-POSIX
    }
  } catch {
    // Logging must never break hooks
  }
}

export function readRecentDiagLogs(limit = 40, logPath = DEFAULT_LOG_PATH): readonly DiagLogEntry[] {
  if (!existsSync(logPath)) return [];
  try {
    if (lstatSync(logPath).isSymbolicLink()) return [];
    const lines = readFileSync(logPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    return lines
      .slice(-limit)
      .map((l) => {
        try {
          return JSON.parse(l) as DiagLogEntry;
        } catch {
          return null;
        }
      })
      .filter((x): x is DiagLogEntry => x !== null);
  } catch {
    return [];
  }
}
