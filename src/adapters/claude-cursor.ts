import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyFileChanges,
  readJsonStrict,
  removeMarkerBlock,
  updateMarkerBlock,
} from './fs-tx.js';
import type {
  AdapterContext,
  DoctorCheck,
  FileChange,
  HostAdapter,
  HostDetectResult,
  HostEvent,
  InstallResult,
  OrchestratorOutput,
} from './types.js';

const MD_START = '<!-- skill-orchestrator:start -->';
const MD_END = '<!-- skill-orchestrator:end -->';

function isOrchestratorCommand(cmd: unknown): boolean {
  return (
    typeof cmd === 'string' &&
    cmd.includes('skill-orchestrator') &&
    (cmd.includes('hook.js') || cmd.includes('hook-entry'))
  );
}

function upsertClaudeHookEvent(
  hooksObj: Record<string, unknown>,
  eventName: string,
  command: string,
  timeout: number,
  matcher?: string,
): void {
  const existing = Array.isArray(hooksObj[eventName]) ? (hooksObj[eventName] as Record<string, unknown>[]) : [];
  const filtered = existing.filter((entry) => {
    const inner = Array.isArray(entry?.hooks) ? (entry.hooks as Record<string, unknown>[]) : [];
    return !inner.some((h) => isOrchestratorCommand(h?.command));
  });
  filtered.push({
    ...(matcher ? { matcher } : {}),
    hooks: [{ type: 'command', command, timeout }],
  });
  hooksObj[eventName] = filtered;
}

function removeClaudeHookEvent(hooksObj: Record<string, unknown>, eventName: string): boolean {
  const existing = Array.isArray(hooksObj[eventName]) ? (hooksObj[eventName] as Record<string, unknown>[]) : [];
  const filtered = existing.filter((entry) => {
    const inner = Array.isArray(entry?.hooks) ? (entry.hooks as Record<string, unknown>[]) : [];
    return !inner.some((h) => isOrchestratorCommand(h?.command));
  });
  const changed = filtered.length !== existing.length;
  if (filtered.length === 0) {
    delete hooksObj[eventName];
  } else {
    hooksObj[eventName] = filtered;
  }
  return changed;
}

function buildClaudeRulesBlock(): string {
  return `## Skill Orchestrator v2

- When a \`[Skill Orchestrator | id=...]\` routing block appears, inspect the listed \`SKILL.md\` files before coding.
- Drop any skills listed under \`Cancelled from previous turn\`.
- Run project verification commands when \`[Skill Orchestrator | Stop Gate]\` flags unverified code edits.`;
}

function parseClaudeEvent(raw: Record<string, unknown>): HostEvent {
  const eventName = String(raw.hook_event_name ?? raw.event ?? '').trim();
  const conversationId = String(raw.session_id ?? raw.conversation_id ?? 'default');
  const cwd = typeof raw.cwd === 'string' && raw.cwd ? [raw.cwd] : [];

  if (eventName === 'SessionStart') {
    return { kind: 'session_start', conversationId, workspacePaths: cwd };
  }

  if (eventName === 'UserPromptSubmit' || typeof raw.prompt === 'string') {
    const prompt = String(raw.prompt ?? raw.user_prompt ?? '');
    return { kind: 'user_prompt', conversationId, prompt, workspacePaths: cwd };
  }

  if (eventName === 'PostToolUse') {
    const toolName = String(raw.tool_name ?? '').trim();
    const toolInput = (raw.tool_input && typeof raw.tool_input === 'object' ? raw.tool_input : {}) as Record<string, unknown>;
    const toolResponse = raw.tool_response ?? raw.tool_output;

    if (toolName === 'Bash' || toolName.toLowerCase().includes('bash') || toolName.toLowerCase().includes('shell')) {
      const command = String(toolInput.command ?? '');
      let exitCode: number | undefined;
      if (typeof raw.exit_code === 'number') exitCode = raw.exit_code;
      else if (toolResponse && typeof toolResponse === 'object') {
        const respObj = toolResponse as Record<string, unknown>;
        if (typeof respObj.exit_code === 'number') exitCode = respObj.exit_code;
        else if (typeof respObj.exitCode === 'number') exitCode = respObj.exitCode;
        else if (respObj.interrupted === true || respObj.is_error === true) exitCode = 1;
      }
      const outputSnippet =
        typeof toolResponse === 'string'
          ? toolResponse.slice(0, 1500)
          : toolResponse && typeof toolResponse === 'object'
            ? JSON.stringify(toolResponse).slice(0, 1500)
            : '';
      return { kind: 'post_tool_use', conversationId, tool: 'shell', command, exitCode, outputSnippet, workspacePaths: cwd };
    }

    if (toolName === 'Edit' || toolName === 'Write' || toolName === 'MultiEdit') {
      const filePath = String(toolInput.file_path ?? toolInput.path ?? '');
      return {
        kind: 'post_tool_use',
        conversationId,
        tool: 'edit',
        editedFiles: filePath ? [filePath] : [],
        workspacePaths: cwd,
      };
    }

    return { kind: 'post_tool_use', conversationId, tool: 'other', workspacePaths: cwd };
  }

  if (eventName === 'Stop') {
    return { kind: 'stop', conversationId, workspacePaths: cwd };
  }

  return { kind: 'unknown' };
}

export const claudeCodeAdapter: HostAdapter = {
  id: 'claude-code',
  displayName: 'Claude Code',
  tier: 'verified',
  capabilities: {
    hooks: true,
    mcp: false,
    rules: true,
    stopGate: true,
    requiresWorkspace: false,
  },

  detect(ctx: AdapterContext): HostDetectResult {
    const claudeDir = join(ctx.homeDir, '.claude');
    const settingsPath = join(claudeDir, 'settings.json');
    const detectedHost = existsSync(claudeDir);
    let installed = false;
    if (existsSync(settingsPath)) {
      try {
        installed = readFileSync(settingsPath, 'utf8').includes('skill-orchestrator');
      } catch {
        installed = false;
      }
    }
    return {
      host: 'claude-code',
      displayName: 'Claude Code',
      tier: 'verified',
      detectedHost,
      installed,
      detail: installed ? settingsPath : detectedHost ? 'Claude Code detected (not installed)' : '~/.claude not found',
    };
  },

  planInstall(ctx: AdapterContext): { readonly changes: readonly FileChange[]; readonly notes: readonly string[] } {
    const claudeDir = join(ctx.homeDir, '.claude');
    const settingsPath = join(claudeDir, 'settings.json');
    const claudeMdPath = join(claudeDir, 'CLAUDE.md');
    const hookCmd = `node ${JSON.stringify(ctx.distHookPath)} --host claude-code`;

    const settings = readJsonStrict<Record<string, unknown>>(settingsPath, {});
    const hooksObj: Record<string, unknown> =
      settings.hooks && typeof settings.hooks === 'object' && !Array.isArray(settings.hooks)
        ? { ...(settings.hooks as Record<string, unknown>) }
        : {};

    upsertClaudeHookEvent(hooksObj, 'SessionStart', hookCmd, 5);
    upsertClaudeHookEvent(hooksObj, 'UserPromptSubmit', hookCmd, 8);
    upsertClaudeHookEvent(hooksObj, 'PostToolUse', hookCmd, 5, 'Bash|Edit|Write|MultiEdit');
    upsertClaudeHookEvent(hooksObj, 'Stop', hookCmd, 5);

    const nextSettings = { ...settings, hooks: hooksObj };
    const existingMd = existsSync(claudeMdPath) ? readFileSync(claudeMdPath, 'utf8') : '';
    const nextMd = updateMarkerBlock(existingMd, MD_START, MD_END, buildClaudeRulesBlock());

    return {
      changes: [
        {
          path: settingsPath,
          action: existsSync(settingsPath) ? 'update' : 'create',
          description: 'Register SessionStart, UserPromptSubmit, PostToolUse, Stop hooks in ~/.claude/settings.json',
          content: `${JSON.stringify(nextSettings, null, 2)}\n`,
        },
        {
          path: claudeMdPath,
          action: existsSync(claudeMdPath) ? 'update' : 'create',
          description: 'Add Skill Orchestrator routing protocol section to ~/.claude/CLAUDE.md',
          content: nextMd,
        },
      ],
      notes: ['Restart Claude Code or start a new session for updated hooks to take effect.'],
    };
  },

  planUninstall(ctx: AdapterContext): { readonly changes: readonly FileChange[]; readonly notes: readonly string[] } {
    const claudeDir = join(ctx.homeDir, '.claude');
    const settingsPath = join(claudeDir, 'settings.json');
    const claudeMdPath = join(claudeDir, 'CLAUDE.md');
    const changes: FileChange[] = [];

    if (existsSync(settingsPath)) {
      const settings = readJsonStrict<Record<string, unknown>>(settingsPath, {});
      if (settings.hooks && typeof settings.hooks === 'object' && !Array.isArray(settings.hooks)) {
        const hooksObj = { ...(settings.hooks as Record<string, unknown>) };
        let changed = false;
        for (const ev of ['SessionStart', 'UserPromptSubmit', 'PostToolUse', 'Stop']) {
          if (removeClaudeHookEvent(hooksObj, ev)) changed = true;
        }
        if (changed) {
          const next = { ...settings };
          if (Object.keys(hooksObj).length === 0) delete next.hooks;
          else next.hooks = hooksObj;
          changes.push({
            path: settingsPath,
            action: 'update',
            description: 'Remove Skill Orchestrator hooks from ~/.claude/settings.json',
            content: `${JSON.stringify(next, null, 2)}\n`,
          });
        }
      }
    }

    if (existsSync(claudeMdPath)) {
      const existingMd = readFileSync(claudeMdPath, 'utf8');
      const stripped = removeMarkerBlock(existingMd, MD_START, MD_END);
      if (stripped.changed) {
        changes.push({
          path: claudeMdPath,
          action: stripped.isEmpty ? 'delete' : 'update',
          description: 'Remove Skill Orchestrator section from ~/.claude/CLAUDE.md',
          content: stripped.content,
        });
      }
    }

    return { changes, notes: [] };
  },

  install(ctx: AdapterContext, options = {}): InstallResult {
    const plan = this.planInstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'claude-code', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  uninstall(ctx: AdapterContext, options = {}): InstallResult {
    const plan = this.planUninstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'claude-code', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  doctor(ctx: AdapterContext): readonly DoctorCheck[] {
    const settingsPath = join(ctx.homeDir, '.claude', 'settings.json');
    if (!existsSync(settingsPath)) {
      return [{ name: 'claude-code:settings', status: 'warn', detail: '~/.claude/settings.json not found' }];
    }
    try {
      const settings = readJsonStrict<Record<string, unknown>>(settingsPath, {});
      const hooks = (settings.hooks ?? {}) as Record<string, unknown>;
      const hasPrompt = JSON.stringify(hooks.UserPromptSubmit ?? '').includes('skill-orchestrator');
      const hasStop = JSON.stringify(hooks.Stop ?? '').includes('skill-orchestrator');
      return [
        {
          name: 'claude-code:hooks',
          status: hasPrompt && hasStop ? 'ok' : 'warn',
          detail: hasPrompt && hasStop ? 'UserPromptSubmit + PostToolUse + Stop configured' : 'Not fully configured',
        },
      ];
    } catch (err) {
      return [{ name: 'claude-code:settings', status: 'fail', detail: String(err) }];
    }
  },

  parseEvent: parseClaudeEvent,

  formatOutput(event: HostEvent, output: OrchestratorOutput): Record<string, unknown> {
    if (event.kind === 'stop' && output.blockStop && output.stopReason) {
      return {
        decision: 'block',
        reason: output.stopReason,
      };
    }
    if ((event.kind === 'user_prompt' || event.kind === 'post_tool_use') && output.additionalContext) {
      return {
        hookSpecificOutput: {
          hookEventName: event.kind === 'user_prompt' ? 'UserPromptSubmit' : 'PostToolUse',
          additionalContext: output.additionalContext,
        },
      };
    }
    return {};
  },
};

function buildCursorRuleMdc(): string {
  return `---
description: Skill Orchestrator v2 read-only MCP routing protocol for Cursor
alwaysApply: true
---

# Skill Orchestrator (Cursor)

Before starting a non-trivial coding, debugging, design, or review task:
1. Call the \`skill-orchestrator\` MCP tool \`search_skills\` with a concise description of the user's request.
2. If a matching skill is returned, call \`get_skill\` to read its instructions before proceeding.
3. Follow the skill's verification steps before concluding.
`;
}

function buildCursorLegacyHooksCleanup(cursorDir: string): FileChange | null {
  const hooksPath = join(cursorDir, 'hooks.json');
  if (!existsSync(hooksPath)) return null;
  const hooks = readJsonStrict<Record<string, unknown>>(hooksPath, {});
  const hooksMap =
    hooks.hooks && typeof hooks.hooks === 'object' && !Array.isArray(hooks.hooks)
      ? { ...(hooks.hooks as Record<string, unknown>) }
      : null;
  if (!hooksMap) return null;

  const before = Array.isArray(hooksMap.beforeSubmitPrompt)
    ? (hooksMap.beforeSubmitPrompt as Record<string, unknown>[])
    : [];
  const cleaned = before.filter((entry) => !isOrchestratorCommand(entry?.command));
  if (cleaned.length === before.length) return null;

  if (cleaned.length === 0) delete hooksMap.beforeSubmitPrompt;
  else hooksMap.beforeSubmitPrompt = cleaned;

  const next = { ...hooks, hooks: hooksMap };
  return {
    path: hooksPath,
    action: 'update',
    description: 'Remove legacy v1 beforeSubmitPrompt hook from ~/.cursor/hooks.json',
    content: `${JSON.stringify(next, null, 2)}\n`,
  };
}

export const cursorAdapter: HostAdapter = {
  id: 'cursor',
  displayName: 'Cursor',
  tier: 'verified',
  capabilities: {
    hooks: false,
    mcp: true,
    rules: true,
    stopGate: false,
    requiresWorkspace: false,
  },

  detect(ctx: AdapterContext): HostDetectResult {
    const cursorDir = join(ctx.homeDir, '.cursor');
    const mcpPath = join(cursorDir, 'mcp.json');
    const detectedHost = existsSync(cursorDir);
    let installed = false;
    if (existsSync(mcpPath)) {
      try {
        installed = readFileSync(mcpPath, 'utf8').includes('skill-orchestrator');
      } catch {
        installed = false;
      }
    }
    return {
      host: 'cursor',
      displayName: 'Cursor',
      tier: 'verified',
      detectedHost,
      installed,
      detail: installed ? mcpPath : detectedHost ? 'Cursor detected (not installed)' : '~/.cursor not found',
    };
  },

  planInstall(ctx: AdapterContext): { readonly changes: readonly FileChange[]; readonly notes: readonly string[] } {
    const cursorDir = join(ctx.homeDir, '.cursor');
    const mcpPath = join(cursorDir, 'mcp.json');
    const rulePath = join(cursorDir, 'rules', 'skill-orchestrator.mdc');

    const mcp = readJsonStrict<Record<string, unknown>>(mcpPath, {});
    const servers =
      mcp.mcpServers && typeof mcp.mcpServers === 'object' && !Array.isArray(mcp.mcpServers)
        ? { ...(mcp.mcpServers as Record<string, unknown>) }
        : {};
    servers['skill-orchestrator'] = {
      command: 'node',
      args: [ctx.distMcpPath],
    };

    const changes: FileChange[] = [
      {
        path: mcpPath,
        action: existsSync(mcpPath) ? 'update' : 'create',
        description: 'Register read-only MCP server in ~/.cursor/mcp.json',
        content: `${JSON.stringify({ ...mcp, mcpServers: servers }, null, 2)}\n`,
      },
      {
        path: rulePath,
        action: existsSync(rulePath) ? 'update' : 'create',
        description: 'Install Cursor alwaysApply rule at ~/.cursor/rules/skill-orchestrator.mdc',
        content: buildCursorRuleMdc(),
      },
    ];

    const cleanup = buildCursorLegacyHooksCleanup(cursorDir);
    if (cleanup) changes.push(cleanup);

    return {
      changes,
      notes: [
        'Cursor beforeSubmitPrompt does not support context injection; v2 uses ~/.cursor/mcp.json + .mdc rule instead.',
      ],
    };
  },

  planUninstall(ctx: AdapterContext): { readonly changes: readonly FileChange[]; readonly notes: readonly string[] } {
    const cursorDir = join(ctx.homeDir, '.cursor');
    const mcpPath = join(cursorDir, 'mcp.json');
    const rulePath = join(cursorDir, 'rules', 'skill-orchestrator.mdc');
    const changes: FileChange[] = [];

    if (existsSync(mcpPath)) {
      const mcp = readJsonStrict<Record<string, unknown>>(mcpPath, {});
      if (mcp.mcpServers && typeof mcp.mcpServers === 'object' && !Array.isArray(mcp.mcpServers)) {
        const servers = { ...(mcp.mcpServers as Record<string, unknown>) };
        if ('skill-orchestrator' in servers) {
          delete servers['skill-orchestrator'];
          changes.push({
            path: mcpPath,
            action: 'update',
            description: 'Remove skill-orchestrator from ~/.cursor/mcp.json',
            content: `${JSON.stringify({ ...mcp, mcpServers: servers }, null, 2)}\n`,
          });
        }
      }
    }

    if (existsSync(rulePath)) {
      changes.push({ path: rulePath, action: 'delete', description: 'Remove ~/.cursor/rules/skill-orchestrator.mdc' });
    }

    const cleanup = buildCursorLegacyHooksCleanup(cursorDir);
    if (cleanup) changes.push(cleanup);

    return { changes, notes: [] };
  },

  install(ctx: AdapterContext, options = {}): InstallResult {
    const plan = this.planInstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'cursor', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  uninstall(ctx: AdapterContext, options = {}): InstallResult {
    const plan = this.planUninstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'cursor', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  doctor(ctx: AdapterContext): readonly DoctorCheck[] {
    const cursorDir = join(ctx.homeDir, '.cursor');
    const mcpPath = join(cursorDir, 'mcp.json');
    const checks: DoctorCheck[] = [];
    if (!existsSync(mcpPath)) {
      checks.push({ name: 'cursor:mcp', status: 'warn', detail: '~/.cursor/mcp.json not found' });
    } else {
      try {
        const mcp = readJsonStrict<Record<string, unknown>>(mcpPath, {});
        const servers = (mcp.mcpServers ?? {}) as Record<string, unknown>;
        checks.push({
          name: 'cursor:mcp',
          status: 'skill-orchestrator' in servers ? 'ok' : 'warn',
          detail: 'skill-orchestrator' in servers ? 'Read-only MCP configured' : 'Not registered',
        });
      } catch (err) {
        checks.push({ name: 'cursor:mcp', status: 'fail', detail: String(err) });
      }
    }
    const hooksPath = join(cursorDir, 'hooks.json');
    if (existsSync(hooksPath) && readFileSync(hooksPath, 'utf8').includes('skill-orchestrator')) {
      checks.push({
        name: 'cursor:legacy-hook',
        status: 'warn',
        detail: 'Legacy beforeSubmitPrompt hook detected in ~/.cursor/hooks.json; run install --host cursor to clean up',
      });
    }
    return checks;
  },

  parseEvent(): HostEvent {
    return { kind: 'unknown' };
  },

  formatOutput(): Record<string, unknown> {
    return {};
  },
};
