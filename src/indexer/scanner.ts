import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DEFAULT_INDEX_PATH } from '../config/store.js';
import type { IndexedPlugin, IndexedSkill, IndexedSubagent, SkillIndex } from '../config/types.js';
import { MULTIMODAL_ATTACHMENT_RULES } from './synonyms.js';

export interface ScanOptions {
  readonly homeDir?: string;
  readonly workspacePaths?: readonly string[];
  readonly cachePath?: string;
  readonly forceRebuild?: boolean;
}

interface SkillRootSpec {
  readonly dir: string;
  readonly host: string;
  readonly source: string;
  readonly priority: number;
}

function parseFrontmatter(content: string): {
  readonly name?: string;
  readonly description?: string;
  readonly manualOnly: boolean;
} {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match?.[1]) {
    return { manualOnly: false };
  }
  const fm = match[1];
  const nameMatch = fm.match(/^name:\s*(.+)$/m);
  const manualOnly = /^disable-model-invocation:\s*true\s*$/im.test(fm);

  let description: string | undefined;
  const descMatch = fm.match(/^description:\s*(.*)$/m);
  if (descMatch) {
    const firstLine = (descMatch[1] ?? '').trim();
    if (firstLine === '>' || firstLine === '|-' || firstLine === '>-' || firstLine === '|') {
      const startIdx = (descMatch.index ?? 0) + descMatch[0].length;
      const tail = fm.slice(startIdx).split(/\r?\n/);
      const blockLines: string[] = [];
      for (const line of tail) {
        if (!line.trim()) {
          if (blockLines.length > 0) blockLines.push('');
          continue;
        }
        if (/^\s+/.test(line)) {
          blockLines.push(line.trim());
        } else {
          break;
        }
      }
      description = blockLines.join(' ').trim();
    } else {
      description = firstLine.replace(/^["']|["']$/g, '').trim();
    }
  }

  return {
    name: nameMatch?.[1]?.trim().replace(/^["']|["']$/g, ''),
    description,
    manualOnly,
  };
}

function inferAttachmentTriggers(name: string, description: string): readonly string[] {
  const lower = `${name} ${description}`.toLowerCase();
  const triggers: string[] = [];
  for (const rule of MULTIMODAL_ATTACHMENT_RULES) {
    if (rule.skillBoosts.includes(name) || rule.skillBoosts.some((b) => lower.includes(b))) {
      triggers.push(rule.kind);
    }
  }
  return triggers;
}

function extractTags(name: string, description: string): readonly string[] {
  const tokens = `${name} ${description}`
    .toLowerCase()
    .replace(/[^a-zа-яё0-9_-]+/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return Array.from(new Set(tokens)).slice(0, 32);
}

function scanSkillDir(spec: SkillRootSpec, skillsByKey: Map<string, IndexedSkill>): void {
  if (!existsSync(spec.dir)) {
    return;
  }
  let entries: string[];
  try {
    entries = readdirSync(spec.dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const skillFolder = join(spec.dir, entry);
    const skillMd = join(skillFolder, 'SKILL.md');
    if (!existsSync(skillMd)) {
      continue;
    }
    try {
      const raw = readFileSync(skillMd, 'utf8');
      const fm = parseFrontmatter(raw);
      const name = fm.name || entry;
      const description = fm.description || `Skill ${name}`;
      const existing = skillsByKey.get(name);
      if (existing && existing.priority >= spec.priority) {
        continue;
      }
      skillsByKey.set(name, {
        id: `${spec.source}:${name}`,
        name,
        description,
        path: skillMd,
        source: spec.source,
        host: spec.host,
        priority: spec.priority,
        manualOnly: fm.manualOnly,
        tags: extractTags(name, description),
        attachmentTriggers: inferAttachmentTriggers(name, description),
      });
    } catch {
      // Skip unreadable SKILL.md
    }
  }
}

function scanAgentsDir(dir: string, source: string, out: Map<string, IndexedSubagent>): void {
  if (!existsSync(dir)) return;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    let mdPath: string | undefined;
    if (entry.endsWith('.md')) {
      mdPath = full;
    } else if (existsSync(join(full, 'agent.md'))) {
      mdPath = join(full, 'agent.md');
    }
    if (!mdPath) continue;
    try {
      const raw = readFileSync(mdPath, 'utf8');
      const fm = parseFrontmatter(raw);
      const name = fm.name || basename(entry, '.md');
      if (!out.has(name)) {
        out.set(name, {
          name,
          description: fm.description || `Custom subagent ${name}`,
          source,
          path: mdPath,
        });
      }
    } catch {
      // Skip unreadable agent file
    }
  }
}

function readJsonSafe<T>(filePath: string): T | null {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function buildSkillIndex(options: ScanOptions = {}): SkillIndex {
  const home = options.homeDir || homedir();
  const workspaces = options.workspacePaths ?? [];
  const skillsByName = new Map<string, IndexedSkill>();
  const plugins: IndexedPlugin[] = [];
  const subagentsByName = new Map<string, IndexedSubagent>();

  subagentsByName.set('browser', {
    name: 'browser',
    description: 'Native Chrome DevTools browser subagent for live web pages, clicking, forms, screenshots, and web apps.',
    source: 'antigravity-builtin',
  });
  subagentsByName.set('research', {
    name: 'research',
    description: 'Read-only research subagent for broad codebase exploration and web/documentation surveys.',
    source: 'antigravity-builtin',
  });

  const roots: SkillRootSpec[] = [];

  for (const ws of workspaces) {
    roots.push(
      { dir: join(ws, '.agents', 'skills'), host: 'workspace', source: 'workspace:.agents', priority: 100 },
      { dir: join(ws, '.claude', 'skills'), host: 'claude-code', source: 'workspace:.claude', priority: 95 },
      { dir: join(ws, '.cursor', 'skills'), host: 'cursor', source: 'workspace:.cursor', priority: 92 },
      { dir: join(ws, '.github', 'skills'), host: 'vscode', source: 'workspace:.github', priority: 90 },
    );
    scanAgentsDir(join(ws, '.agents', 'agents'), 'workspace', subagentsByName);
  }

  roots.push(
    { dir: join(home, '.gemini', 'config', 'skills'), host: 'antigravity', source: 'antigravity:global', priority: 85 },
    { dir: join(home, '.claude', 'skills'), host: 'claude-code', source: 'claude:global', priority: 75 },
    { dir: join(home, '.config', 'opencode', 'skills'), host: 'opencode', source: 'opencode:global', priority: 72 },
    { dir: join(home, '.cursor', 'skills'), host: 'cursor', source: 'cursor:global', priority: 70 },
    { dir: join(home, '.roo', 'skills'), host: 'roo', source: 'roo:global', priority: 68 },
    { dir: join(home, '.agents', 'skills'), host: 'universal', source: 'universal:global', priority: 65 },
  );

  const pluginsRoot = join(home, '.gemini', 'config', 'plugins');
  if (existsSync(pluginsRoot)) {
    let pluginDirs: string[] = [];
    try {
      pluginDirs = readdirSync(pluginsRoot);
    } catch {
      pluginDirs = [];
    }
    for (const dirName of pluginDirs) {
      if (dirName === 'skill-orchestrator') continue;
      const pluginPath = join(pluginsRoot, dirName);
      try {
        if (!statSync(pluginPath).isDirectory()) continue;
      } catch {
        continue;
      }

      const manifest = readJsonSafe<{ name?: string; description?: string }>(join(pluginPath, 'plugin.json'));
      const mcpCfg = readJsonSafe<{ mcpServers?: Record<string, unknown> }>(join(pluginPath, 'mcp_config.json'));
      const mcpServers = Object.keys(mcpCfg?.mcpServers ?? {});
      const pluginName = manifest?.name || dirName;

      const beforeCount = skillsByName.size;
      const pluginSkillsDir = join(pluginPath, 'skills');
      roots.push({
        dir: pluginSkillsDir,
        host: 'antigravity',
        source: `plugin:${pluginName}`,
        priority: 55,
      });

      scanAgentsDir(join(pluginPath, 'agents'), `plugin:${pluginName}`, subagentsByName);

      let skillDirCount = 0;
      if (existsSync(pluginSkillsDir)) {
        try {
          skillDirCount = readdirSync(pluginSkillsDir).filter((d) =>
            existsSync(join(pluginSkillsDir, d, 'SKILL.md')),
          ).length;
        } catch {
          skillDirCount = Math.max(0, skillsByName.size - beforeCount);
        }
      }

      plugins.push({
        name: pluginName,
        dir: dirName,
        description: manifest?.description || `Plugin ${pluginName}`,
        path: pluginPath,
        mcpServers,
        skillCount: skillDirCount,
      });
    }
  }

  const globalMcp = readJsonSafe<{ mcpServers?: Record<string, unknown> }>(join(home, '.gemini', 'config', 'mcp_config.json'));
  const globalMcpNames = Object.keys(globalMcp?.mcpServers ?? {});
  if (globalMcpNames.length > 0) {
    plugins.push({
      name: 'user-global-mcp',
      dir: 'mcp_config.json',
      description: 'Global user MCP servers configured in ~/.gemini/config/mcp_config.json',
      path: join(home, '.gemini', 'config', 'mcp_config.json'),
      mcpServers: globalMcpNames,
      skillCount: 0,
    });
  }

  roots.push({
    dir: join(home, '.gemini', 'antigravity', 'builtin', 'skills'),
    host: 'antigravity',
    source: 'antigravity:builtin',
    priority: 40,
  });

  roots.sort((a, b) => b.priority - a.priority);
  for (const root of roots) {
    scanSkillDir(root, skillsByName);
  }

  const index: SkillIndex = {
    version: 1,
    builtAt: new Date().toISOString(),
    skills: Array.from(skillsByName.values()).sort((a, b) => a.name.localeCompare(b.name)),
    plugins: plugins.sort((a, b) => a.name.localeCompare(b.name)),
    subagents: Array.from(subagentsByName.values()).sort((a, b) => a.name.localeCompare(b.name)),
  };

  const cachePath = options.cachePath ?? DEFAULT_INDEX_PATH;
  try {
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  } catch {
    // Non-fatal cache write failure
  }

  return index;
}

export function loadOrBuildSkillIndex(options: ScanOptions = {}): SkillIndex {
  const cachePath = options.cachePath ?? DEFAULT_INDEX_PATH;
  if (!options.forceRebuild && existsSync(cachePath)) {
    try {
      const stat = statSync(cachePath);
      const ageMs = Date.now() - stat.mtimeMs;
      if (ageMs < 15 * 60 * 1000 && (!options.workspacePaths || options.workspacePaths.length === 0)) {
        const parsed = JSON.parse(readFileSync(cachePath, 'utf8')) as SkillIndex;
        if (parsed.version === 1 && Array.isArray(parsed.skills)) {
          return parsed;
        }
      }
    } catch {
      // Rebuild below
    }
  }
  return buildSkillIndex(options);
}
