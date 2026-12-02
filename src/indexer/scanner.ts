import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import {
  canonicalizeWorkspacePath,
  DEFAULT_CACHE_DIR,
  DEFAULT_INDEX_PATH,
} from '../config/store.js';
import type {
  IndexedPlugin,
  IndexedSkill,
  IndexedSubagent,
  SkillConflict,
  SkillIndex,
  SkillLifecycle,
} from '../config/types.js';
import { asBoolean, asNumber, asString, asStringList, parseFrontmatter } from './frontmatter.js';

export interface ScanOptions {
  readonly homeDir?: string;
  readonly workspacePaths?: readonly string[];
  readonly trustedWorkspaces?: readonly string[];
  readonly allowUntrustedWorkspaceSkills?: boolean;
  readonly hostFilter?: string;
  readonly extraSkillDirs?: readonly { readonly dir: string; readonly source: string; readonly host?: string; readonly priority?: number }[];
  readonly cachePath?: string;
  readonly cacheDir?: string;
}

interface ScanRoot {
  readonly dir: string;
  readonly source: string;
  readonly host: string;
  readonly priority: number;
  readonly untrustedWorkspace: boolean;
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function computeSha256(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function estimateTokens(byteSize: number): number {
  return Math.max(1, Math.ceil(byteSize / 4));
}

function isWorkspaceTrusted(workspacePath: string, trustedList: readonly string[]): boolean {
  const canonicalWs = canonicalizeWorkspacePath(workspacePath);
  for (const trusted of trustedList) {
    const canonicalTrusted = canonicalizeWorkspacePath(trusted);
    if (canonicalWs === canonicalTrusted) return true;
  }
  return false;
}

function collectSkillFilesRecursive(rootDir: string, maxDepth = 3, depth = 0): readonly string[] {
  if (!isDir(rootDir) || depth > maxDepth) return [];
  const results: string[] = [];

  let entries: string[];
  try {
    entries = readdirSync(rootDir).sort();
  } catch {
    return [];
  }

  for (const entry of entries) {
    if (entry === 'node_modules' || entry === '.git' || entry === 'dist' || entry === 'build') continue;
    const full = join(rootDir, entry);
    try {
      const lst = lstatSync(full);
      if (lst.isSymbolicLink()) continue;
    } catch {
      continue;
    }

    if (entry === 'SKILL.md' && isFile(full)) {
      results.push(full);
    } else if (depth < maxDepth && isDir(full)) {
      results.push(...collectSkillFilesRecursive(full, maxDepth, depth + 1));
    }
  }

  return results;
}

function parseSkillFile(
  skillFile: string,
  source: string,
  host: string,
  basePriority: number,
  untrustedWorkspace: boolean,
): IndexedSkill | null {
  try {
    const raw = readFileSync(skillFile, 'utf8');
    const byteSize = Buffer.byteLength(raw, 'utf8');
    const contentHash = computeSha256(raw).slice(0, 16);
    const { data, body } = parseFrontmatter(raw);
    const fallbackName = basename(dirname(skillFile));
    const name = asString(data.name) || fallbackName;
    let description = asString(data.description);
    if (!description) {
      const firstPara = body
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 10 && !l.startsWith('#') && !l.startsWith('```'));
      description = firstPara ? firstPara.slice(0, 240) : '';
    }
    if (!name) return null;

    const rawLifecycle = asString(data.lifecycle).toLowerCase();
    const lifecycle: SkillLifecycle =
      rawLifecycle === 'deprecated' || rawLifecycle === 'experimental' ? rawLifecycle : 'active';

    const manualOnly =
      asBoolean(data['disable-model-invocation'], false) ||
      asBoolean(data.disableModelInvocation, false) ||
      asBoolean(data.manualOnly, false);

    const priority = asNumber(data.priority, basePriority);
    const keywords = asStringList(data.keywords);
    const tags = asStringList(data.tags);
    const conflictWith = asStringList(data.conflict_with ?? data.conflictWith);
    const expiresAt = asString(data.expires_at ?? data.expiresAt) || undefined;
    const attachmentTriggers = asStringList(data.attachment_triggers ?? data.attachmentTriggers);

    const id = `${source}:${name}`;
    return {
      id,
      name,
      description,
      path: skillFile,
      source,
      host,
      priority,
      manualOnly,
      untrustedWorkspace,
      keywords,
      tags,
      conflictWith,
      lifecycle,
      ...(expiresAt ? { expiresAt } : {}),
      contentHash,
      byteSize,
      tokenEstimate: estimateTokens(byteSize),
      attachmentTriggers,
    };
  } catch {
    return null;
  }
}

function scanAgentsDirectory(dir: string, source: string, host: string): readonly IndexedSubagent[] {
  if (!isDir(dir)) return [];
  const results: IndexedSubagent[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir).sort();
  } catch {
    return [];
  }

  for (const entry of entries) {
    if (!entry.endsWith('.md')) continue;
    const full = join(dir, entry);
    try {
      if (lstatSync(full).isSymbolicLink()) continue;
      if (!isFile(full)) continue;
      const raw = readFileSync(full, 'utf8');
      const { data } = parseFrontmatter(raw);
      const name = asString(data.name) || entry.replace(/\.md$/i, '');
      const description = asString(data.description);
      if (name) {
        results.push({ name, description, source, host, path: full });
      }
    } catch {
      // Skip unreadable agent file
    }
  }
  return results;
}

function scanPluginsDirectory(
  pluginsRoot: string,
  host: string,
  basePriority: number,
): {
  readonly plugins: readonly IndexedPlugin[];
  readonly skills: readonly IndexedSkill[];
  readonly subagents: readonly IndexedSubagent[];
} {
  if (!isDir(pluginsRoot)) return { plugins: [], skills: [], subagents: [] };

  const plugins: IndexedPlugin[] = [];
  const skills: IndexedSkill[] = [];
  const subagents: IndexedSubagent[] = [];

  let entries: string[];
  try {
    entries = readdirSync(pluginsRoot).sort();
  } catch {
    return { plugins: [], skills: [], subagents: [] };
  }

  for (const entry of entries) {
    const pluginDir = join(pluginsRoot, entry);
    if (!isDir(pluginDir)) continue;
    try {
      if (lstatSync(pluginDir).isSymbolicLink()) continue;
    } catch {
      continue;
    }

    let pluginName = entry;
    let description = '';
    const pluginJsonPath = join(pluginDir, 'plugin.json');
    if (isFile(pluginJsonPath)) {
      try {
        const parsed = JSON.parse(readFileSync(pluginJsonPath, 'utf8')) as {
          name?: string;
          description?: string;
        };
        if (parsed.name) pluginName = parsed.name;
        if (parsed.description) description = parsed.description;
      } catch {
        // Ignore malformed plugin.json
      }
    }

    const mcpServers: string[] = [];
    const mcpPath = join(pluginDir, 'mcp_config.json');
    if (isFile(mcpPath)) {
      try {
        const mcpParsed = JSON.parse(readFileSync(mcpPath, 'utf8')) as {
          mcpServers?: Record<string, unknown>;
        };
        if (mcpParsed.mcpServers && typeof mcpParsed.mcpServers === 'object') {
          mcpServers.push(...Object.keys(mcpParsed.mcpServers));
        }
      } catch {
        // Ignore malformed mcp_config.json
      }
    }

    const skillFiles = collectSkillFilesRecursive(join(pluginDir, 'skills'), 3);
    const pluginSkills: IndexedSkill[] = [];
    for (const sf of skillFiles) {
      const parsedSkill = parseSkillFile(sf, `plugin:${pluginName}`, host, basePriority, false);
      if (parsedSkill) pluginSkills.push(parsedSkill);
    }
    skills.push(...pluginSkills);

    subagents.push(...scanAgentsDirectory(join(pluginDir, 'agents'), `plugin:${pluginName}`, host));

    plugins.push({
      name: pluginName,
      dir: entry,
      description,
      path: pluginDir,
      mcpServers,
      skillCount: pluginSkills.length,
    });
  }

  return { plugins, skills, subagents };
}

function buildScanRoots(
  home: string,
  options: ScanOptions,
): { readonly roots: readonly ScanRoot[]; readonly untrustedWorkspacesSkipped: readonly string[] } {
  const roots: ScanRoot[] = [
    { dir: join(home, '.gemini', 'config', 'skills'), source: 'antigravity-user', host: 'antigravity', priority: 80, untrustedWorkspace: false },
    { dir: join(home, '.gemini', 'antigravity', 'skills'), source: 'antigravity-legacy', host: 'antigravity', priority: 75, untrustedWorkspace: false },
    { dir: join(home, '.gemini', 'antigravity', 'builtin', 'skills'), source: 'antigravity-builtin', host: 'antigravity', priority: 40, untrustedWorkspace: false },
    { dir: join(home, '.claude', 'skills'), source: 'claude-user', host: 'claude-code', priority: 80, untrustedWorkspace: false },
    { dir: join(home, '.config', 'opencode', 'skills'), source: 'opencode-user', host: 'opencode', priority: 80, untrustedWorkspace: false },
    { dir: join(home, '.codex', 'skills'), source: 'codex-user', host: 'codex', priority: 80, untrustedWorkspace: false },
    { dir: join(home, '.agents', 'skills'), source: 'agents-user', host: 'universal', priority: 78, untrustedWorkspace: false },
    { dir: join(home, '.cursor', 'skills'), source: 'cursor-user', host: 'cursor', priority: 80, untrustedWorkspace: false },
    { dir: join(home, '.cline', 'skills'), source: 'cline-user', host: 'cline', priority: 75, untrustedWorkspace: false },
    { dir: join(home, '.roo', 'skills'), source: 'roo-user', host: 'roo', priority: 75, untrustedWorkspace: false },
  ];

  const trusted = options.trustedWorkspaces ?? [];
  const untrustedWorkspacesSkipped: string[] = [];

  for (const wsRaw of options.workspacePaths ?? []) {
    if (!wsRaw) continue;
    const ws = canonicalizeWorkspacePath(wsRaw);
    const trustedWs = isWorkspaceTrusted(ws, trusted);
    if (!trustedWs && !options.allowUntrustedWorkspaceSkills) {
      const wsCandidateDirs = [
        join(ws, '.agents', 'skills'),
        join(ws, '.claude', 'skills'),
        join(ws, '.gemini', 'skills'),
        join(ws, '.cursor', 'skills'),
        join(ws, '.github', 'skills'),
        join(ws, 'skills'),
      ];
      if (wsCandidateDirs.some((d) => isDir(d))) {
        untrustedWorkspacesSkipped.push(ws);
      }
      continue;
    }

    const wsUntrustedFlag = !trustedWs;
    roots.push(
      { dir: join(ws, '.agents', 'skills'), source: 'workspace', host: 'workspace', priority: 100, untrustedWorkspace: wsUntrustedFlag },
      { dir: join(ws, '.claude', 'skills'), source: 'workspace', host: 'workspace', priority: 100, untrustedWorkspace: wsUntrustedFlag },
      { dir: join(ws, '.gemini', 'skills'), source: 'workspace', host: 'workspace', priority: 100, untrustedWorkspace: wsUntrustedFlag },
      { dir: join(ws, '.cursor', 'skills'), source: 'workspace', host: 'workspace', priority: 100, untrustedWorkspace: wsUntrustedFlag },
      { dir: join(ws, '.github', 'skills'), source: 'workspace', host: 'workspace', priority: 100, untrustedWorkspace: wsUntrustedFlag },
    );
  }

  for (const extra of options.extraSkillDirs ?? []) {
    roots.push({
      dir: resolve(extra.dir),
      source: extra.source,
      host: extra.host ?? 'custom',
      priority: extra.priority ?? 85,
      untrustedWorkspace: false,
    });
  }

  return { roots, untrustedWorkspacesSkipped };
}

function getWorkspaceKey(options: ScanOptions): string {
  const ws = (options.workspacePaths ?? []).map(canonicalizeWorkspacePath).sort();
  const trusted = (options.trustedWorkspaces ?? []).map(canonicalizeWorkspacePath).sort();
  const extras = (options.extraSkillDirs ?? []).map((e) => resolve(e.dir)).sort();
  const host = options.hostFilter ?? '';
  const payload = JSON.stringify({ ws, trusted, extras, host, allowUntrusted: Boolean(options.allowUntrustedWorkspaceSkills) });
  return createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

/**
 * Fast shallow fingerprint over scan roots (root dir mtime + entry count).
 * Executes in <1ms even with 500+ skills.
 */
function computeDirectoriesFingerprint(dirs: readonly string[]): string {
  const parts: string[] = [];
  for (const d of dirs) {
    if (!isDir(d)) continue;
    try {
      const st = statSync(d);
      const entries = readdirSync(d);
      parts.push(`${d}:${Math.floor(st.mtimeMs)}:${entries.length}`);
    } catch {
      // Ignore transient dir error
    }
  }
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 20);
}

export function getWorkspaceIndexCachePath(options: ScanOptions = {}): string {
  if (options.cachePath) return options.cachePath;
  const cacheDir = options.cacheDir || DEFAULT_CACHE_DIR;
  const key = getWorkspaceKey(options);
  return join(cacheDir, `index-${key}.json`);
}

export function buildSkillIndex(options: ScanOptions = {}): SkillIndex {
  const home = options.homeDir || homedir();
  const { roots, untrustedWorkspacesSkipped } = buildScanRoots(home, options);

  const pluginDirs = [
    { dir: join(home, '.gemini', 'config', 'plugins'), host: 'antigravity', priority: 60 },
    { dir: join(home, '.claude', 'plugins'), host: 'claude-code', priority: 60 },
  ];
  const agentDirs = [
    { dir: join(home, '.claude', 'agents'), source: 'claude-user', host: 'claude-code' },
    { dir: join(home, '.gemini', 'config', 'agents'), source: 'antigravity-user', host: 'antigravity' },
  ];

  const fingerprintDirs = [
    ...roots.map((r) => r.dir),
    ...pluginDirs.map((p) => p.dir),
    ...agentDirs.map((a) => a.dir),
  ];
  const fingerprint = computeDirectoriesFingerprint(fingerprintDirs);
  const workspaceKey = getWorkspaceKey(options);

  const allSkills: IndexedSkill[] = [];
  const allPlugins: IndexedPlugin[] = [];
  const allSubagents: IndexedSubagent[] = [];
  const seenPaths = new Set<string>();

  for (const root of roots) {
    if (options.hostFilter && root.host !== 'workspace' && root.host !== 'universal' && root.host !== 'custom' && root.host !== options.hostFilter) {
      continue;
    }
    for (const skillFile of collectSkillFilesRecursive(root.dir, 3)) {
      if (seenPaths.has(skillFile)) continue;
      seenPaths.add(skillFile);
      const skill = parseSkillFile(skillFile, root.source, root.host, root.priority, root.untrustedWorkspace);
      if (skill) allSkills.push(skill);
    }
  }

  for (const pd of pluginDirs) {
    if (options.hostFilter && pd.host !== options.hostFilter) continue;
    const scanned = scanPluginsDirectory(pd.dir, pd.host, pd.priority);
    allPlugins.push(...scanned.plugins);
    for (const sk of scanned.skills) {
      if (!seenPaths.has(sk.path)) {
        seenPaths.add(sk.path);
        allSkills.push(sk);
      }
    }
    allSubagents.push(...scanned.subagents);
  }

  for (const ad of agentDirs) {
    if (options.hostFilter && ad.host !== options.hostFilter) continue;
    allSubagents.push(...scanAgentsDirectory(ad.dir, ad.source, ad.host));
  }

  // Deduplicate skills by id (keep highest priority), and detect cross-source name conflicts
  const byId = new Map<string, IndexedSkill>();
  for (const sk of allSkills) {
    const existing = byId.get(sk.id);
    if (!existing || sk.priority > existing.priority) {
      byId.set(sk.id, sk);
    }
  }
  const dedupedSkills = Array.from(byId.values()).sort((a, b) =>
    a.name === b.name ? b.priority - a.priority : a.name.localeCompare(b.name),
  );

  const byName = new Map<string, IndexedSkill[]>();
  for (const sk of dedupedSkills) {
    const list = byName.get(sk.name) ?? [];
    list.push(sk);
    byName.set(sk.name, list);
  }
  const conflicts: SkillConflict[] = [];
  for (const [name, list] of byName.entries()) {
    if (list.length > 1) {
      conflicts.push({
        name,
        sources: list.map((s) => ({ id: s.id, source: s.source, path: s.path })),
      });
    }
  }

  // Deduplicate subagents by name
  const subByName = new Map<string, IndexedSubagent>();
  for (const sa of allSubagents) {
    if (!subByName.has(sa.name)) subByName.set(sa.name, sa);
  }

  // Deduplicate plugins by name
  const plugByName = new Map<string, IndexedPlugin>();
  for (const pl of allPlugins) {
    if (!plugByName.has(pl.name)) plugByName.set(pl.name, pl);
  }

  const registryHash = createHash('sha256')
    .update(dedupedSkills.map((s) => `${s.id}:${s.contentHash}`).join('\n'))
    .digest('hex')
    .slice(0, 12);

  return {
    version: 2,
    builtAt: new Date().toISOString(),
    registryHash,
    fingerprint,
    workspaceKey,
    untrustedWorkspacesSkipped,
    conflicts,
    skills: dedupedSkills,
    plugins: Array.from(plugByName.values()).sort((a, b) => a.name.localeCompare(b.name)),
    subagents: Array.from(subByName.values()).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function saveSkillIndex(index: SkillIndex, cachePath = DEFAULT_INDEX_PATH): string {
  const dir = dirname(cachePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${cachePath}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(index), { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(tmp, 0o600);
  } catch {
    // Non-POSIX
  }
  renameSync(tmp, cachePath);
  return cachePath;
}

const memIndexCache = new Map<string, SkillIndex>();
const MAX_MEM_INDEX_CACHE = 4;

function rememberIndex(key: string, idx: SkillIndex): void {
  if (memIndexCache.size >= MAX_MEM_INDEX_CACHE) {
    const oldest = memIndexCache.keys().next().value;
    if (oldest !== undefined) memIndexCache.delete(oldest);
  }
  memIndexCache.set(key, idx);
}

export function loadOrBuildSkillIndex(
  options: ScanOptions & { readonly forceRebuild?: boolean } = {},
): SkillIndex {
  const cachePath = getWorkspaceIndexCachePath(options);
  const home = options.homeDir || homedir();
  const { roots } = buildScanRoots(home, options);
  const pluginDirs = [
    join(home, '.gemini', 'config', 'plugins'),
    join(home, '.claude', 'plugins'),
  ];
  const agentDirs = [
    join(home, '.claude', 'agents'),
    join(home, '.gemini', 'config', 'agents'),
  ];
  const currentFingerprint = computeDirectoriesFingerprint([
    ...roots.map((r) => r.dir),
    ...pluginDirs,
    ...agentDirs,
  ]);
  const expectedWorkspaceKey = getWorkspaceKey(options);
  const memKey = `${cachePath}:${expectedWorkspaceKey}:${currentFingerprint}`;

  if (!options.forceRebuild) {
    const memHit = memIndexCache.get(memKey);
    if (memHit) return memHit;
  }

  if (!options.forceRebuild && existsSync(cachePath)) {
    try {
      if (!lstatSync(cachePath).isSymbolicLink()) {
        const cached = JSON.parse(readFileSync(cachePath, 'utf8')) as SkillIndex;
        if (
          cached.version === 2 &&
          cached.workspaceKey === expectedWorkspaceKey &&
          cached.fingerprint === currentFingerprint &&
          Array.isArray(cached.skills)
        ) {
          rememberIndex(memKey, cached);
          return cached;
        }
      }
    } catch {
      // Rebuild on corrupt cache
    }
  }

  const rebuilt = buildSkillIndex(options);
  rememberIndex(memKey, rebuilt);
  try {
    saveSkillIndex(rebuilt, cachePath);
  } catch {
    // Non-fatal
  }
  return rebuilt;
}

export interface SkillDiffReport {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly modified: readonly string[];
}

export function detectSkillChanges(prev: SkillIndex | null, next: SkillIndex): SkillDiffReport {
  if (!prev) {
    return {
      added: next.skills.map((s) => s.id),
      removed: [],
      modified: [],
    };
  }
  const prevMap = new Map(prev.skills.map((s) => [s.id, s]));
  const nextMap = new Map(next.skills.map((s) => [s.id, s]));

  const added: string[] = [];
  const removed: string[] = [];
  const modified: string[] = [];

  for (const [id, sk] of nextMap.entries()) {
    const old = prevMap.get(id);
    if (!old) added.push(id);
    else if (old.contentHash !== sk.contentHash) modified.push(id);
  }
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) removed.push(id);
  }

  return { added, removed, modified };
}

export interface SkillLintIssue {
  readonly severity: 'warn' | 'error';
  readonly skillId: string;
  readonly path: string;
  readonly message: string;
}

export function lintSkills(index: SkillIndex): readonly SkillLintIssue[] {
  const issues: SkillLintIssue[] = [];
  const now = Date.now();

  for (const sk of index.skills) {
    if (!sk.description || sk.description.length < 15) {
      issues.push({
        severity: 'warn',
        skillId: sk.id,
        path: sk.path,
        message: 'Description is empty or too short (< 15 chars); routing recall may suffer.',
      });
    }
    if (sk.tokenEstimate > 4000) {
      issues.push({
        severity: 'warn',
        skillId: sk.id,
        path: sk.path,
        message: `Large SKILL.md (~${sk.tokenEstimate} tokens); consider splitting reference docs into references/.`,
      });
    }
    if (sk.lifecycle === 'deprecated') {
      issues.push({
        severity: 'warn',
        skillId: sk.id,
        path: sk.path,
        message: 'Skill is marked lifecycle: deprecated (excluded from routing).',
      });
    }
    if (sk.expiresAt) {
      const exp = Date.parse(sk.expiresAt);
      if (Number.isFinite(exp) && exp < now) {
        issues.push({
          severity: 'warn',
          skillId: sk.id,
          path: sk.path,
          message: `Skill expired at ${sk.expiresAt} (excluded from routing).`,
        });
      }
    }
  }

  for (const conflict of index.conflicts) {
    issues.push({
      severity: 'warn',
      skillId: conflict.name,
      path: conflict.sources.map((s) => s.path).join(', '),
      message: `Duplicate skill name "${conflict.name}" across ${conflict.sources.length} sources: ${conflict.sources.map((s) => s.source).join(', ')}.`,
    });
  }

  return issues;
}
