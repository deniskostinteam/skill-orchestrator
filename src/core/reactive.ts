import { closeSync, existsSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IndexedSkill, SkillIndex } from '../config/types.js';
import { detectAttachments } from '../indexer/synonyms.js';

export interface SessionState {
  readonly conversationId: string;
  readonly suggestedSkills: readonly string[];
  readonly suggestedPlugins: readonly string[];
  readonly editedFiles: readonly string[];
  readonly verified: boolean;
  readonly stopGateTriggered: boolean;
  readonly lastAnalyzedOffset: number;
}

export function getSessionStatePath(conversationId: string): string {
  const safeId = conversationId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
  return join(tmpdir(), `skill-orchestrator-session-${safeId}.json`);
}

export function loadSessionState(conversationId: string): SessionState {
  const p = getSessionStatePath(conversationId);
  if (existsSync(p)) {
    try {
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as Partial<SessionState>;
      return {
        conversationId,
        suggestedSkills: parsed.suggestedSkills ?? [],
        suggestedPlugins: parsed.suggestedPlugins ?? [],
        editedFiles: parsed.editedFiles ?? [],
        verified: Boolean(parsed.verified),
        stopGateTriggered: Boolean(parsed.stopGateTriggered),
        lastAnalyzedOffset: parsed.lastAnalyzedOffset ?? 0,
      };
    } catch {
      // Return fresh state
    }
  }
  return {
    conversationId,
    suggestedSkills: [],
    suggestedPlugins: [],
    editedFiles: [],
    verified: false,
    stopGateTriggered: false,
    lastAnalyzedOffset: 0,
  };
}

export function saveSessionState(state: SessionState): void {
  try {
    writeFileSync(getSessionStatePath(state.conversationId), JSON.stringify(state), 'utf8');
  } catch {
    // Non-fatal
  }
}

export function recordSuggested(
  conversationId: string,
  skills: readonly string[],
  plugins: readonly string[] = [],
): SessionState {
  const prev = loadSessionState(conversationId);
  const next: SessionState = {
    ...prev,
    suggestedSkills: Array.from(new Set([...prev.suggestedSkills, ...skills])),
    suggestedPlugins: Array.from(new Set([...prev.suggestedPlugins, ...plugins])),
  };
  saveSessionState(next);
  return next;
}

interface ReactiveSignal {
  readonly id: string;
  readonly pattern: RegExp;
  readonly skills: readonly string[];
  readonly plugins: readonly string[];
  readonly subagents: readonly string[];
  readonly reason: string;
}

const REACTIVE_SIGNALS: readonly ReactiveSignal[] = [
  {
    id: 'ts-build-error',
    pattern: /(error TS\d+|Cannot find module|Build failed|vite.*error|Module not found)/i,
    skills: ['systematic-debugging', 'diagnosing-bugs'],
    plugins: [],
    subagents: ['build-error-resolver'],
    reason: 'Обнаружена ошибка сборки / TypeScript в выводе инструмента',
  },
  {
    id: 'runtime-error',
    pattern: /(Traceback \(most recent call last\)|AssertionError|Command exited with code [1-9]|UnhandledPromiseRejection|SyntaxError:|TypeError:)/i,
    skills: ['systematic-debugging', 'diagnosing-bugs'],
    plugins: [],
    subagents: [],
    reason: 'Обнаружена ошибка выполнения или падение тестов в ответе команды',
  },
  {
    id: 'postgres-supabase',
    pattern: /(SQLSTATE|supabase|create table|alter table|row level security|pg_catalog|RLS policy)/i,
    skills: ['supabase-postgres-best-practices', 'supabase', 'postgres-patterns'],
    plugins: ['supabase_mcp'],
    subagents: ['database-reviewer'],
    reason: 'В ответе обнаружен контекст PostgreSQL / Supabase',
  },
  {
    id: 'react-shadcn',
    pattern: /(components\/ui\/|@radix-ui|shadcn|hydration mismatch|useEffect\(|className=)/i,
    skills: ['vercel-react-best-practices', 'shadcn', 'web-design-guidelines'],
    plugins: [],
    subagents: ['react-reviewer'],
    reason: 'В ответе обнаружен React / Next.js / shadcn UI код',
  },
  {
    id: 'missing-tool-auth',
    pattern: /(command not found|not installed|no plugin|unsupported service|missing integration)/i,
    skills: ['find-skills', 'skill-scout'],
    plugins: [],
    subagents: [],
    reason: 'Обнаружена нехватка инструмента или интеграции — проверь search_marketplace / find-skills',
  },
];

export interface ReactiveAnalysisResult {
  readonly triggered: boolean;
  readonly reasons: readonly string[];
  readonly newSkills: readonly IndexedSkill[];
  readonly newPlugins: readonly string[];
  readonly newSubagents: readonly string[];
}

export function readTranscriptTail(transcriptPath: string, maxBytes = 14000): { readonly text: string; readonly fileSize: number } {
  if (!transcriptPath || !existsSync(transcriptPath)) {
    return { text: '', fileSize: 0 };
  }
  try {
    const stat = statSync(transcriptPath);
    const size = stat.size;
    const start = Math.max(0, size - maxBytes);
    const length = size - start;
    if (length <= 0) return { text: '', fileSize: size };
    const buf = Buffer.alloc(length);
    const fd = openSync(transcriptPath, 'r');
    try {
      readSync(fd, buf, 0, length, start);
    } finally {
      closeSync(fd);
    }
    return { text: buf.toString('utf8'), fileSize: size };
  } catch {
    return { text: '', fileSize: 0 };
  }
}

export function analyzeOutputReactively(
  outputText: string,
  conversationId: string,
  index: SkillIndex,
  options?: { readonly fileSize?: number },
): ReactiveAnalysisResult {
  const state = loadSessionState(conversationId);
  if (options?.fileSize !== undefined && options.fileSize <= state.lastAnalyzedOffset) {
    return { triggered: false, reasons: [], newSkills: [], newPlugins: [], newSubagents: [] };
  }

  const skillByName = new Map(index.skills.map((s) => [s.name, s]));
  const alreadySkills = new Set(state.suggestedSkills);
  const alreadyPlugins = new Set(state.suggestedPlugins);

  const matchedSkills: IndexedSkill[] = [];
  const matchedPlugins = new Set<string>();
  const matchedSubagents = new Set<string>();
  const reasons: string[] = [];

  for (const sig of REACTIVE_SIGNALS) {
    if (!sig.pattern.test(outputText)) continue;
    let addedSomething = false;
    for (const name of sig.skills) {
      const found = skillByName.get(name);
      if (found && !alreadySkills.has(name) && !matchedSkills.some((x) => x.name === name)) {
        matchedSkills.push(found);
        addedSomething = true;
      }
    }
    for (const p of sig.plugins) {
      if (!alreadyPlugins.has(p)) {
        matchedPlugins.add(p);
        addedSomething = true;
      }
    }
    for (const a of sig.subagents) {
      matchedSubagents.add(a);
    }
    if (addedSomething) {
      reasons.push(sig.reason);
    }
  }

  const attachments = detectAttachments(outputText);
  for (const att of attachments) {
    for (const name of att.skillBoosts) {
      const found = skillByName.get(name);
      if (found && !alreadySkills.has(name) && !matchedSkills.some((x) => x.name === name)) {
        matchedSkills.push(found);
        reasons.push(`В ответе появился формат/модальность: ${att.kind}`);
        break;
      }
    }
  }

  const editedMatch = /(write_file|edit_file|replace_file_content)/i.test(outputText);
  const verifiedMatch = /(verification-before-completion|npm test|pytest|tsc --noEmit|Command exited with code 0.*test)/i.test(outputText);

  const updatedState: SessionState = {
    ...state,
    suggestedSkills: Array.from(new Set([...state.suggestedSkills, ...matchedSkills.map((s) => s.name)])),
    suggestedPlugins: Array.from(new Set([...state.suggestedPlugins, ...matchedPlugins])),
    editedFiles: editedMatch ? Array.from(new Set([...state.editedFiles, 'code-edited'])) : state.editedFiles,
    verified: state.verified || verifiedMatch,
    lastAnalyzedOffset: options?.fileSize ?? state.lastAnalyzedOffset,
  };
  saveSessionState(updatedState);

  const uniqueReasons = Array.from(new Set(reasons));
  const cappedSkills = matchedSkills.slice(0, 3);
  const triggered = cappedSkills.length > 0 || matchedPlugins.size > 0;

  return {
    triggered,
    reasons: uniqueReasons,
    newSkills: cappedSkills,
    newPlugins: Array.from(matchedPlugins),
    newSubagents: Array.from(matchedSubagents),
  };
}

export function formatReactiveInjection(result: ReactiveAnalysisResult): string {
  const lines = [
    '[Skill Orchestrator — Реактивный подбор по ответу инструмента]',
    `Причина: ${result.reasons.join('; ')}`,
  ];
  if (result.newSkills.length > 0) {
    lines.push('Дополнительно подключи скиллы (read_file):');
    for (const s of result.newSkills) {
      lines.push(`- ${s.name}: ${s.path}`);
    }
  }
  if (result.newPlugins.length > 0) {
    lines.push(`Релевантные MCP/плагины: ${result.newPlugins.join(', ')}`);
  }
  if (result.newSubagents.length > 0) {
    lines.push(`Релевантные субагенты: ${result.newSubagents.join(', ')}`);
  }
  return lines.join('\n');
}
