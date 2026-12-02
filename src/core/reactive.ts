import type { OrchestratorConfig, SkillIndex } from '../config/types.js';
import { loadSessionState, saveSessionState } from './session-store.js';

export interface ReactiveShellInput {
  readonly conversationId: string;
  readonly toolName: string;
  readonly exitCode?: number;
  readonly command?: string;
  readonly outputSnippet?: string;
  readonly sessionsDir?: string;
}

export interface ReactiveAdvice {
  readonly shouldInject: boolean;
  readonly reason: string;
  readonly additionalContext: string;
  readonly suggestedSkills: readonly string[];
}

interface FailurePattern {
  readonly id: string;
  readonly rx: RegExp;
  readonly preferredSkills: readonly string[];
  readonly preferredSubagents: readonly string[];
  readonly label: string;
}

const FAILURE_PATTERNS: readonly FailurePattern[] = [
  {
    id: 'build-ts',
    rx: /error TS\d+|Cannot find module|Build failed|compilation failed|SyntaxError|Module not found/i,
    preferredSkills: ['systematic-debugging', 'diagnosing-bugs'],
    preferredSubagents: ['build-error-resolver'],
    label: 'Build / TypeScript failure',
  },
  {
    id: 'test-fail',
    rx: /FAIL\s+|AssertionError|Expected .* to |not ok \d+|pytest.*FAILED|Tests?: .*failed/i,
    preferredSkills: ['systematic-debugging', 'tdd', 'test-driven-development'],
    preferredSubagents: ['tdd-guide'],
    label: 'Test suite failure',
  },
  {
    id: 'runtime-error',
    rx: /TypeError:|ReferenceError:|UnhandledPromiseRejection|ECONNREFUSED|ENOENT|Traceback \(most recent call last\)|panic:/i,
    preferredSkills: ['systematic-debugging', 'diagnosing-bugs'],
    preferredSubagents: [],
    label: 'Runtime error',
  },
];

function findExistingSkill(index: SkillIndex, candidates: readonly string[]): { readonly name: string; readonly path: string } | null {
  for (const name of candidates) {
    const found = index.skills.find((s) => s.name === name && !s.manualOnly && s.lifecycle !== 'deprecated');
    if (found) return { name: found.name, path: found.path };
  }
  return null;
}

function findExistingSubagent(index: SkillIndex, candidates: readonly string[]): string | null {
  for (const name of candidates) {
    if (index.subagents.some((a) => a.name === name)) return name;
  }
  return null;
}

/**
 * Deterministic reactive helper triggered ONLY on real failed shell commands (exitCode !== 0).
 * Validates every recommended skill/subagent against the live SkillIndex and deduplicates per session.
 */
export function evaluateReactiveShellError(
  input: ReactiveShellInput,
  config: OrchestratorConfig,
  index: SkillIndex,
): ReactiveAdvice {
  if (!config.reactiveOnShellError || config.mode === 'off') {
    return { shouldInject: false, reason: 'disabled', additionalContext: '', suggestedSkills: [] };
  }

  if (input.toolName !== 'shell' || input.exitCode === undefined || input.exitCode === 0) {
    return { shouldInject: false, reason: 'not-a-shell-error', additionalContext: '', suggestedSkills: [] };
  }

  const combined = `${input.command ?? ''}\n${input.outputSnippet ?? ''}`;
  const matched = FAILURE_PATTERNS.find((p) => p.rx.test(combined)) ?? {
    id: 'generic-shell-error',
    rx: /.*/,
    preferredSkills: ['systematic-debugging', 'diagnosing-bugs'],
    preferredSubagents: [],
    label: `Command exited with code ${input.exitCode}`,
  };

  const session = loadSessionState(input.conversationId, input.sessionsDir);
  const alreadySuggested = new Set(session.suggestedSkills);

  const skill = findExistingSkill(index, matched.preferredSkills);
  const subagent = findExistingSubagent(index, matched.preferredSubagents);

  const newSkills: string[] = [];
  const lines: string[] = [];

  if (skill && !alreadySuggested.has(skill.name)) {
    newSkills.push(skill.name);
    lines.push(`- Skill: ${skill.name} (${skill.path})`);
  }
  if (subagent && !alreadySuggested.has(`subagent:${subagent}`)) {
    newSkills.push(`subagent:${subagent}`);
    lines.push(`- Subagent: ${subagent}`);
  }

  if (lines.length === 0) {
    return {
      shouldInject: false,
      reason: 'already-suggested-or-unavailable',
      additionalContext: '',
      suggestedSkills: [],
    };
  }

  saveSessionState(
    {
      ...session,
      suggestedSkills: Array.from(new Set([...session.suggestedSkills, ...newSkills])),
    },
    input.sessionsDir,
  );

  const additionalContext = [
    `[Skill Orchestrator | Reactive | ${matched.label}]`,
    'Consider structured root-cause diagnosis before retrying:',
    ...lines,
  ].join('\n');

  return {
    shouldInject: true,
    reason: matched.id,
    additionalContext,
    suggestedSkills: newSkills,
  };
}
