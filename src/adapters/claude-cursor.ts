import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadConfig } from '../config/store.js';
import type { OrchestratorConfig, SkillIndex } from '../config/types.js';
import { isTrivialOrConfirmationPrompt } from '../core/matcher.js';
import {
  analyzeOutputReactively,
  formatReactiveInjection,
  recordSuggested,
} from '../core/reactive.js';
import { formatSystemInstruction, orchestratePrompt } from '../core/rewriter.js';
import { evaluateStopGate } from '../core/stop-gate.js';
import { buildSkillIndex, loadOrBuildSkillIndex } from '../indexer/scanner.js';

export interface ClaudeCursorHookPayload {
  readonly session_id?: string;
  readonly cwd?: string;
  readonly transcript_path?: string;
  readonly hook_event_name?: string;
  readonly prompt?: string;
  readonly tool_name?: string;
  readonly tool_response?: unknown;
  readonly stop_hook_active?: boolean;
}

export async function handleClaudeCursorHook(
  payload: ClaudeCursorHookPayload,
  options?: {
    readonly config?: OrchestratorConfig;
    readonly index?: SkillIndex;
    readonly disableLlm?: boolean;
    readonly fetchImpl?: typeof fetch;
  },
): Promise<Record<string, unknown>> {
  const event = payload.hook_event_name || '';
  const config = options?.config ?? loadConfig();
  const workspaces = payload.cwd ? [payload.cwd] : [];
  const conversationId = payload.session_id || 'claude-default';

  if (event === 'SessionStart') {
    buildSkillIndex({ workspacePaths: workspaces, forceRebuild: true });
    return {};
  }

  if (event === 'UserPromptSubmit') {
    const prompt = (payload.prompt ?? '').trim();
    if (!prompt || isTrivialOrConfirmationPrompt(prompt)) {
      return {};
    }
    const index = options?.index ?? loadOrBuildSkillIndex({ workspacePaths: workspaces });
    const result = await orchestratePrompt({
      prompt,
      workspacePaths: workspaces,
      config,
      index,
      disableLlm: options?.disableLlm,
      fetchImpl: options?.fetchImpl,
    });

    recordSuggested(
      conversationId,
      result.selectedSkills.map((s) => s.name),
      result.selectedPluginsMcp.map((p) => p.name),
    );

    const additionalContext = formatSystemInstruction(prompt, result, config);
    return {
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext,
      },
    };
  }

  if (event === 'PostToolUse') {
    const index = options?.index ?? loadOrBuildSkillIndex({ workspacePaths: workspaces });
    const responseText =
      typeof payload.tool_response === 'string'
        ? payload.tool_response
        : JSON.stringify(payload.tool_response ?? '');
    if (!responseText) return {};

    const reactive = analyzeOutputReactively(responseText, conversationId, index);
    if (!reactive.triggered) return {};

    return {
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: formatReactiveInjection(reactive),
      },
    };
  }

  if (event === 'Stop') {
    const index = options?.index ?? loadOrBuildSkillIndex({ workspacePaths: workspaces });
    const gate = evaluateStopGate(
      {
        conversationId,
        transcriptPath: payload.transcript_path,
        continuationActive: payload.stop_hook_active,
      },
      config,
      index,
    );
    if (gate.decision === 'continue') {
      return {
        decision: 'block',
        reason: gate.reason,
      };
    }
    return {};
  }

  return {};
}

export function installClaudeCodeHooks(options: {
  readonly hookScriptPath: string;
  readonly homeDir?: string;
}): string {
  const home = options.homeDir || homedir();
  const settingsPath = join(home, '.claude', 'settings.json');
  const absHook = resolve(options.hookScriptPath);
  const cmd = `node "${absHook}" --host claude-code`;

  let current: Record<string, unknown> = {};
  if (existsSync(settingsPath)) {
    try {
      current = JSON.parse(readFileSync(settingsPath, 'utf8')) as Record<string, unknown>;
    } catch {
      current = {};
    }
  }

  const hooks = (current.hooks as Record<string, unknown[]> | undefined) ?? {};
  const appendUnique = (eventName: string, entry: Record<string, unknown>): void => {
    const list = Array.isArray(hooks[eventName]) ? [...hooks[eventName]!] : [];
    const serialized = JSON.stringify(entry);
    if (!list.some((x) => JSON.stringify(x).includes('skill-orchestrator') || JSON.stringify(x) === serialized)) {
      list.push(entry);
    }
    hooks[eventName] = list;
  };

  appendUnique('UserPromptSubmit', {
    hooks: [{ type: 'command', command: cmd, timeout: 25 }],
  });
  appendUnique('PostToolUse', {
    matcher: '*',
    hooks: [{ type: 'command', command: cmd, timeout: 10 }],
  });
  appendUnique('Stop', {
    hooks: [{ type: 'command', command: cmd, timeout: 10 }],
  });

  const next = { ...current, hooks };
  mkdirSync(dirname(settingsPath), { recursive: true });
  writeFileSync(settingsPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return settingsPath;
}

export function installCursorHooks(options: {
  readonly hookScriptPath: string;
  readonly homeDir?: string;
}): string {
  const home = options.homeDir || homedir();
  const hooksPath = join(home, '.cursor', 'hooks.json');
  const absHook = resolve(options.hookScriptPath);
  const cmd = `node "${absHook}" --host cursor`;

  let current: Record<string, unknown> = { version: 1, hooks: {} };
  if (existsSync(hooksPath)) {
    try {
      current = JSON.parse(readFileSync(hooksPath, 'utf8')) as Record<string, unknown>;
    } catch {
      current = { version: 1, hooks: {} };
    }
  }
  const hooks = (current.hooks as Record<string, unknown[]> | undefined) ?? {};
  const beforeSubmit = Array.isArray(hooks.beforeSubmitPrompt) ? [...hooks.beforeSubmitPrompt] : [];
  if (!beforeSubmit.some((x) => JSON.stringify(x).includes('skill-orchestrator'))) {
    beforeSubmit.push({ command: cmd });
  }
  hooks.beforeSubmitPrompt = beforeSubmit;

  mkdirSync(dirname(hooksPath), { recursive: true });
  writeFileSync(hooksPath, `${JSON.stringify({ ...current, hooks }, null, 2)}\n`, 'utf8');
  return hooksPath;
}
