import { randomBytes } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import type { FileChange } from './types.js';

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function assertSafeTargetPath(targetPath: string): string {
  const normalized = targetPath.normalize('NFC');
  if (!normalized || normalized.includes('\0')) {
    throw new Error(`Unsafe target path: "${targetPath}"`);
  }
  const segments = normalized.split(/[\\/]+/);
  for (const seg of segments) {
    if (seg === '..') {
      throw new Error(`Path traversal segment ".." rejected: "${targetPath}"`);
    }
    if (WINDOWS_RESERVED_NAMES.test(seg)) {
      throw new Error(`Reserved OS filename rejected: "${seg}" in "${targetPath}"`);
    }
  }
  const base = basename(normalized);
  if (!base) {
    throw new Error(`Empty target filename: "${targetPath}"`);
  }
  return resolve(normalized);
}

export function readJsonStrict<T extends Record<string, unknown>>(filePath: string, fallback: T): T {
  const safePath = assertSafeTargetPath(filePath);
  if (!existsSync(safePath)) return { ...fallback };
  const raw = readFileSync(safePath, 'utf8');
  if (!raw.trim()) return { ...fallback };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Root JSON value is not an object');
    }
    return parsed as T;
  } catch (err) {
    throw new Error(
      `Refusing to modify corrupt JSON at ${safePath}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function updateMarkerBlock(
  existingContent: string,
  startMarker: string,
  endMarker: string,
  innerContent: string,
): string {
  const block = `${startMarker}\n${innerContent.trimEnd()}\n${endMarker}`;
  const rx = new RegExp(`${escapeRegExp(startMarker)}[\\s\\S]*?${escapeRegExp(endMarker)}`, 'm');

  if (rx.test(existingContent)) {
    const replaced = existingContent.replace(rx, block);
    return replaced.endsWith('\n') ? replaced : `${replaced}\n`;
  }

  const trimmed = existingContent.trimEnd();
  if (!trimmed) return `${block}\n`;
  return `${trimmed}\n\n${block}\n`;
}

export function removeMarkerBlock(
  existingContent: string,
  startMarker: string,
  endMarker: string,
): { readonly content: string; readonly changed: boolean; readonly isEmpty: boolean } {
  const rx = new RegExp(`\\r?\\n?\\r?\\n?${escapeRegExp(startMarker)}[\\s\\S]*?${escapeRegExp(endMarker)}\\r?\\n?`, 'm');
  if (!rx.test(existingContent)) {
    return { content: existingContent, changed: false, isEmpty: existingContent.trim().length === 0 };
  }
  const stripped = existingContent.replace(rx, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!stripped) {
    return { content: '', changed: true, isEmpty: true };
  }
  return { content: `${stripped}\n`, changed: true, isEmpty: false };
}

export function applyFileChanges(
  changes: readonly FileChange[],
  options: { readonly dryRun?: boolean } = {},
): { readonly backups: readonly string[] } {
  const validated = changes.map((c) => ({
    ...c,
    path: assertSafeTargetPath(c.path),
  }));

  if (options.dryRun) {
    return { backups: [] };
  }

  const backups: string[] = [];
  const applied: { readonly path: string; readonly backupPath?: string; readonly existed: boolean }[] = [];

  try {
    for (const change of validated) {
      const existed = existsSync(change.path);
      if (existed && lstatSync(change.path).isSymbolicLink()) {
        throw new Error(`Refusing to overwrite symlink at ${change.path}`);
      }

      let backupPath: string | undefined;
      if (existed) {
        backupPath = `${change.path}.bak`;
        copyFileSync(change.path, backupPath);
        backups.push(backupPath);
      }

      if (change.action === 'delete') {
        if (existed) unlinkSync(change.path);
      } else {
        mkdirSync(dirname(change.path), { recursive: true });
        const tmp = `${change.path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
        writeFileSync(tmp, change.content ?? '', 'utf8');
        renameSync(tmp, change.path);
      }

      applied.push({ path: change.path, backupPath, existed });
    }
  } catch (err) {
    for (let i = applied.length - 1; i >= 0; i -= 1) {
      const rec = applied[i]!;
      try {
        if (rec.existed && rec.backupPath && existsSync(rec.backupPath)) {
          copyFileSync(rec.backupPath, rec.path);
        } else if (!rec.existed && existsSync(rec.path)) {
          unlinkSync(rec.path);
        }
      } catch {
        // Best-effort rollback
      }
    }
    throw err;
  }

  return { backups };
}
