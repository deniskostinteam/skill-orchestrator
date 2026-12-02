import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
  HostId,
  InstallResult,
} from './types.js';

const MD_START = '<!-- skill-orchestrator:start -->';
const MD_END = '<!-- skill-orchestrator:end -->';
const TOML_START = '# --- skill-orchestrator:start ---';
const TOML_END = '# --- skill-orchestrator:end ---';

function buildMcpRulesMarkdown(hostTitle: string): string {
  return `## Skill Orchestrator v2 (${hostTitle})

Before executing non-trivial tasks:
1. Call the read-only \`skill-orchestrator\` MCP tool \`search_skills\` with the task summary.
2. When relevant skills are returned, call \`get_skill\` to read the matching \`SKILL.md\` instructions.
3. Verify your work (tests, typecheck, build) before completing.`;
}

function escapeTomlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function buildCodexTomlBlock(ctx: AdapterContext): string {
  return `[mcp_servers.skill_orchestrator]
command = "node"
args = ["${escapeTomlString(ctx.distMcpPath)}"]`;
}

function requireWorkspace(ctx: AdapterContext, host: HostId): string {
  if (!ctx.workspaceDir || !ctx.workspaceDir.trim()) {
    throw new Error(
      `Host "${host}" installs into a workspace directory. Pass --workspace <dir> explicitly (refusing to write blindly into cwd).`,
    );
  }
  return resolve(ctx.workspaceDir);
}

const noopParse = (): HostEvent => ({ kind: 'unknown' });
const noopFormat = (): Record<string, unknown> => ({});

export const opencodeAdapter: HostAdapter = {
  id: 'opencode',
  displayName: 'OpenCode',
  tier: 'verified',
  capabilities: { hooks: false, mcp: true, rules: true, stopGate: false, requiresWorkspace: false },

  detect(ctx: AdapterContext): HostDetectResult {
    const dir = join(ctx.homeDir, '.config', 'opencode');
    const cfgPath = join(dir, 'opencode.json');
    const detectedHost = existsSync(dir);
    let installed = false;
    if (existsSync(cfgPath)) {
      try {
        installed = readFileSync(cfgPath, 'utf8').includes('skill-orchestrator');
      } catch {
        installed = false;
      }
    }
    return {
      host: 'opencode',
      displayName: 'OpenCode',
      tier: 'verified',
      detectedHost,
      installed,
      detail: installed ? cfgPath : detectedHost ? 'OpenCode detected (not installed)' : '~/.config/opencode not found',
    };
  },

  planInstall(ctx: AdapterContext) {
    const dir = join(ctx.homeDir, '.config', 'opencode');
    const cfgPath = join(dir, 'opencode.json');
    const agentsPath = join(dir, 'AGENTS.md');

    const cfg = readJsonStrict<Record<string, unknown>>(cfgPath, {});
    const mcp =
      cfg.mcp && typeof cfg.mcp === 'object' && !Array.isArray(cfg.mcp)
        ? { ...(cfg.mcp as Record<string, unknown>) }
        : {};
    mcp['skill-orchestrator'] = {
      type: 'local',
      command: ['node', ctx.distMcpPath],
      enabled: true,
    };

    const existingAgents = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : '';
    const nextAgents = updateMarkerBlock(existingAgents, MD_START, MD_END, buildMcpRulesMarkdown('OpenCode'));

    return {
      changes: [
        {
          path: cfgPath,
          action: existsSync(cfgPath) ? 'update' : 'create',
          description: 'Register read-only MCP server in ~/.config/opencode/opencode.json',
          content: `${JSON.stringify({ ...cfg, mcp }, null, 2)}\n`,
        },
        {
          path: agentsPath,
          action: existsSync(agentsPath) ? 'update' : 'create',
          description: 'Add Skill Orchestrator MCP instructions to ~/.config/opencode/AGENTS.md',
          content: nextAgents,
        },
      ],
      notes: ['OpenCode loads local MCP servers from ~/.config/opencode/opencode.json on next launch.'],
    };
  },

  planUninstall(ctx: AdapterContext) {
    const dir = join(ctx.homeDir, '.config', 'opencode');
    const cfgPath = join(dir, 'opencode.json');
    const agentsPath = join(dir, 'AGENTS.md');
    const changes: FileChange[] = [];

    if (existsSync(cfgPath)) {
      const cfg = readJsonStrict<Record<string, unknown>>(cfgPath, {});
      if (cfg.mcp && typeof cfg.mcp === 'object' && !Array.isArray(cfg.mcp)) {
        const mcp = { ...(cfg.mcp as Record<string, unknown>) };
        if ('skill-orchestrator' in mcp) {
          delete mcp['skill-orchestrator'];
          changes.push({
            path: cfgPath,
            action: 'update',
            description: 'Remove skill-orchestrator from ~/.config/opencode/opencode.json',
            content: `${JSON.stringify({ ...cfg, mcp }, null, 2)}\n`,
          });
        }
      }
    }

    if (existsSync(agentsPath)) {
      const stripped = removeMarkerBlock(readFileSync(agentsPath, 'utf8'), MD_START, MD_END);
      if (stripped.changed) {
        changes.push({
          path: agentsPath,
          action: stripped.isEmpty ? 'delete' : 'update',
          description: 'Remove Skill Orchestrator section from ~/.config/opencode/AGENTS.md',
          content: stripped.content,
        });
      }
    }
    return { changes, notes: [] };
  },

  install(ctx, options = {}): InstallResult {
    const plan = this.planInstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'opencode', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  uninstall(ctx, options = {}): InstallResult {
    const plan = this.planUninstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'opencode', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  doctor(ctx): readonly DoctorCheck[] {
    const cfgPath = join(ctx.homeDir, '.config', 'opencode', 'opencode.json');
    if (!existsSync(cfgPath)) return [{ name: 'opencode:mcp', status: 'warn', detail: 'Not installed' }];
    try {
      const cfg = readJsonStrict<Record<string, unknown>>(cfgPath, {});
      const mcp = (cfg.mcp ?? {}) as Record<string, unknown>;
      return [{
        name: 'opencode:mcp',
        status: 'skill-orchestrator' in mcp ? 'ok' : 'warn',
        detail: 'skill-orchestrator' in mcp ? 'Read-only MCP configured' : 'Not registered',
      }];
    } catch (err) {
      return [{ name: 'opencode:mcp', status: 'fail', detail: String(err) }];
    }
  },

  parseEvent: noopParse,
  formatOutput: noopFormat,
};

export const codexAdapter: HostAdapter = {
  id: 'codex',
  displayName: 'OpenAI Codex CLI',
  tier: 'verified',
  capabilities: { hooks: false, mcp: true, rules: true, stopGate: false, requiresWorkspace: false },

  detect(ctx: AdapterContext): HostDetectResult {
    const dir = join(ctx.homeDir, '.codex');
    const tomlPath = join(dir, 'config.toml');
    const detectedHost = existsSync(dir);
    let installed = false;
    if (existsSync(tomlPath)) {
      try {
        installed = readFileSync(tomlPath, 'utf8').includes('[mcp_servers.skill_orchestrator]');
      } catch {
        installed = false;
      }
    }
    return {
      host: 'codex',
      displayName: 'OpenAI Codex CLI',
      tier: 'verified',
      detectedHost,
      installed,
      detail: installed ? tomlPath : detectedHost ? 'Codex detected (not installed)' : '~/.codex not found',
    };
  },

  planInstall(ctx: AdapterContext) {
    const dir = join(ctx.homeDir, '.codex');
    const tomlPath = join(dir, 'config.toml');
    const agentsPath = join(dir, 'AGENTS.md');

    const existingToml = existsSync(tomlPath) ? readFileSync(tomlPath, 'utf8') : '';
    const nextToml = updateMarkerBlock(existingToml, TOML_START, TOML_END, buildCodexTomlBlock(ctx));

    const existingAgents = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : '';
    const nextAgents = updateMarkerBlock(existingAgents, MD_START, MD_END, buildMcpRulesMarkdown('Codex CLI'));

    return {
      changes: [
        {
          path: tomlPath,
          action: existsSync(tomlPath) ? 'update' : 'create',
          description: 'Append [mcp_servers.skill_orchestrator] block to ~/.codex/config.toml',
          content: nextToml,
        },
        {
          path: agentsPath,
          action: existsSync(agentsPath) ? 'update' : 'create',
          description: 'Add Skill Orchestrator section to ~/.codex/AGENTS.md',
          content: nextAgents,
        },
      ],
      notes: ['Codex CLI reads [mcp_servers.skill_orchestrator] from ~/.codex/config.toml.'],
    };
  },

  planUninstall(ctx: AdapterContext) {
    const dir = join(ctx.homeDir, '.codex');
    const tomlPath = join(dir, 'config.toml');
    const agentsPath = join(dir, 'AGENTS.md');
    const changes: FileChange[] = [];

    if (existsSync(tomlPath)) {
      const stripped = removeMarkerBlock(readFileSync(tomlPath, 'utf8'), TOML_START, TOML_END);
      if (stripped.changed) {
        changes.push({
          path: tomlPath,
          action: stripped.isEmpty ? 'delete' : 'update',
          description: 'Remove [mcp_servers.skill_orchestrator] block from ~/.codex/config.toml',
          content: stripped.content,
        });
      }
    }

    if (existsSync(agentsPath)) {
      const stripped = removeMarkerBlock(readFileSync(agentsPath, 'utf8'), MD_START, MD_END);
      if (stripped.changed) {
        changes.push({
          path: agentsPath,
          action: stripped.isEmpty ? 'delete' : 'update',
          description: 'Remove Skill Orchestrator section from ~/.codex/AGENTS.md',
          content: stripped.content,
        });
      }
    }

    return { changes, notes: [] };
  },

  install(ctx, options = {}): InstallResult {
    const plan = this.planInstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'codex', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  uninstall(ctx, options = {}): InstallResult {
    const plan = this.planUninstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'codex', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  doctor(ctx): readonly DoctorCheck[] {
    const tomlPath = join(ctx.homeDir, '.codex', 'config.toml');
    if (!existsSync(tomlPath)) return [{ name: 'codex:mcp', status: 'warn', detail: '~/.codex/config.toml not found' }];
    const has = readFileSync(tomlPath, 'utf8').includes('[mcp_servers.skill_orchestrator]');
    return [{
      name: 'codex:mcp',
      status: has ? 'ok' : 'warn',
      detail: has ? '[mcp_servers.skill_orchestrator] present' : 'Not registered',
    }];
  },

  parseEvent: noopParse,
  formatOutput: noopFormat,
};

export const vscodeAdapter: HostAdapter = {
  id: 'vscode',
  displayName: 'VS Code (Copilot MCP)',
  tier: 'verified',
  capabilities: { hooks: false, mcp: true, rules: true, stopGate: false, requiresWorkspace: true },

  detect(ctx: AdapterContext): HostDetectResult {
    const ws = ctx.workspaceDir ? resolve(ctx.workspaceDir) : undefined;
    const mcpPath = ws ? join(ws, '.vscode', 'mcp.json') : undefined;
    const detectedHost = Boolean(ws && existsSync(ws));
    let installed = false;
    if (mcpPath && existsSync(mcpPath)) {
      try {
        installed = readFileSync(mcpPath, 'utf8').includes('skill-orchestrator');
      } catch {
        installed = false;
      }
    }
    return {
      host: 'vscode',
      displayName: 'VS Code (Copilot MCP)',
      tier: 'verified',
      detectedHost,
      installed,
      detail: installed && mcpPath ? mcpPath : 'Requires --workspace <dir>',
    };
  },

  planInstall(ctx: AdapterContext) {
    const ws = requireWorkspace(ctx, 'vscode');
    const mcpPath = join(ws, '.vscode', 'mcp.json');
    const instrPath = join(ws, '.github', 'copilot-instructions.md');

    const cfg = readJsonStrict<Record<string, unknown>>(mcpPath, {});
    const servers =
      cfg.servers && typeof cfg.servers === 'object' && !Array.isArray(cfg.servers)
        ? { ...(cfg.servers as Record<string, unknown>) }
        : {};
    servers['skill-orchestrator'] = {
      type: 'stdio',
      command: 'node',
      args: [ctx.distMcpPath],
    };

    const existingInstr = existsSync(instrPath) ? readFileSync(instrPath, 'utf8') : '';
    const nextInstr = updateMarkerBlock(existingInstr, MD_START, MD_END, buildMcpRulesMarkdown('VS Code'));

    return {
      changes: [
        {
          path: mcpPath,
          action: existsSync(mcpPath) ? 'update' : 'create',
          description: `Register stdio MCP server in ${mcpPath}`,
          content: `${JSON.stringify({ ...cfg, servers }, null, 2)}\n`,
        },
        {
          path: instrPath,
          action: existsSync(instrPath) ? 'update' : 'create',
          description: `Add Skill Orchestrator section to ${instrPath}`,
          content: nextInstr,
        },
      ],
      notes: ['Reload VS Code window to activate .vscode/mcp.json.'],
    };
  },

  planUninstall(ctx: AdapterContext) {
    const ws = requireWorkspace(ctx, 'vscode');
    const mcpPath = join(ws, '.vscode', 'mcp.json');
    const instrPath = join(ws, '.github', 'copilot-instructions.md');
    const changes: FileChange[] = [];

    if (existsSync(mcpPath)) {
      const cfg = readJsonStrict<Record<string, unknown>>(mcpPath, {});
      if (cfg.servers && typeof cfg.servers === 'object' && !Array.isArray(cfg.servers)) {
        const servers = { ...(cfg.servers as Record<string, unknown>) };
        if ('skill-orchestrator' in servers) {
          delete servers['skill-orchestrator'];
          changes.push({
            path: mcpPath,
            action: 'update',
            description: `Remove skill-orchestrator from ${mcpPath}`,
            content: `${JSON.stringify({ ...cfg, servers }, null, 2)}\n`,
          });
        }
      }
    }

    if (existsSync(instrPath)) {
      const stripped = removeMarkerBlock(readFileSync(instrPath, 'utf8'), MD_START, MD_END);
      if (stripped.changed) {
        changes.push({
          path: instrPath,
          action: stripped.isEmpty ? 'delete' : 'update',
          description: `Remove Skill Orchestrator section from ${instrPath}`,
          content: stripped.content,
        });
      }
    }
    return { changes, notes: [] };
  },

  install(ctx, options = {}): InstallResult {
    const plan = this.planInstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'vscode', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  uninstall(ctx, options = {}): InstallResult {
    const plan = this.planUninstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'vscode', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  doctor(ctx): readonly DoctorCheck[] {
    if (!ctx.workspaceDir) {
      return [{ name: 'vscode:mcp', status: 'warn', detail: 'Pass --workspace <dir> to inspect .vscode/mcp.json' }];
    }
    const mcpPath = join(resolve(ctx.workspaceDir), '.vscode', 'mcp.json');
    if (!existsSync(mcpPath)) return [{ name: 'vscode:mcp', status: 'warn', detail: 'Not installed in workspace' }];
    try {
      const cfg = readJsonStrict<Record<string, unknown>>(mcpPath, {});
      const servers = (cfg.servers ?? {}) as Record<string, unknown>;
      return [{
        name: 'vscode:mcp',
        status: 'skill-orchestrator' in servers ? 'ok' : 'warn',
        detail: 'skill-orchestrator' in servers ? 'Read-only MCP configured' : 'Not registered',
      }];
    } catch (err) {
      return [{ name: 'vscode:mcp', status: 'fail', detail: String(err) }];
    }
  },

  parseEvent: noopParse,
  formatOutput: noopFormat,
};

export const clineAdapter: HostAdapter = {
  id: 'cline',
  displayName: 'Cline (Experimental)',
  tier: 'experimental',
  capabilities: { hooks: false, mcp: true, rules: true, stopGate: false, requiresWorkspace: false },

  detect(ctx: AdapterContext): HostDetectResult {
    const dir = join(ctx.homeDir, '.cline');
    const mcpPath = join(dir, 'data', 'settings', 'cline_mcp_settings.json');
    const detectedHost = existsSync(dir);
    let installed = false;
    if (existsSync(mcpPath)) {
      try {
        installed = readFileSync(mcpPath, 'utf8').includes('skill-orchestrator');
      } catch {
        installed = false;
      }
    }
    return {
      host: 'cline',
      displayName: 'Cline (Experimental)',
      tier: 'experimental',
      detectedHost,
      installed,
      detail: installed ? mcpPath : 'Experimental adapter (Cline paths vary across VS Code profiles)',
    };
  },

  planInstall(ctx: AdapterContext) {
    const dir = join(ctx.homeDir, '.cline');
    const mcpPath = join(dir, 'data', 'settings', 'cline_mcp_settings.json');
    const rulePath = join(dir, 'rules', 'skill-orchestrator.md');

    const cfg = readJsonStrict<Record<string, unknown>>(mcpPath, {});
    const servers =
      cfg.mcpServers && typeof cfg.mcpServers === 'object' && !Array.isArray(cfg.mcpServers)
        ? { ...(cfg.mcpServers as Record<string, unknown>) }
        : {};
    servers['skill-orchestrator'] = {
      command: 'node',
      args: [ctx.distMcpPath],
      disabled: false,
    };

    return {
      changes: [
        {
          path: mcpPath,
          action: existsSync(mcpPath) ? 'update' : 'create',
          description: 'Register MCP server in ~/.cline/data/settings/cline_mcp_settings.json',
          content: `${JSON.stringify({ ...cfg, mcpServers: servers }, null, 2)}\n`,
        },
        {
          path: rulePath,
          action: existsSync(rulePath) ? 'update' : 'create',
          description: 'Write Cline rule at ~/.cline/rules/skill-orchestrator.md',
          content: `${buildMcpRulesMarkdown('Cline')}\n`,
        },
      ],
      notes: ['Experimental: if Cline uses VS Code globalStorage for cline_mcp_settings.json on your OS, copy the snippet from MCP Settings UI.'],
    };
  },

  planUninstall(ctx: AdapterContext) {
    const dir = join(ctx.homeDir, '.cline');
    const mcpPath = join(dir, 'data', 'settings', 'cline_mcp_settings.json');
    const rulePath = join(dir, 'rules', 'skill-orchestrator.md');
    const changes: FileChange[] = [];

    if (existsSync(mcpPath)) {
      const cfg = readJsonStrict<Record<string, unknown>>(mcpPath, {});
      if (cfg.mcpServers && typeof cfg.mcpServers === 'object' && !Array.isArray(cfg.mcpServers)) {
        const servers = { ...(cfg.mcpServers as Record<string, unknown>) };
        if ('skill-orchestrator' in servers) {
          delete servers['skill-orchestrator'];
          changes.push({
            path: mcpPath,
            action: 'update',
            description: 'Remove skill-orchestrator from cline_mcp_settings.json',
            content: `${JSON.stringify({ ...cfg, mcpServers: servers }, null, 2)}\n`,
          });
        }
      }
    }
    if (existsSync(rulePath)) {
      changes.push({ path: rulePath, action: 'delete', description: 'Remove ~/.cline/rules/skill-orchestrator.md' });
    }
    return { changes, notes: [] };
  },

  install(ctx, options = {}): InstallResult {
    const plan = this.planInstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'cline', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  uninstall(ctx, options = {}): InstallResult {
    const plan = this.planUninstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'cline', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  doctor(ctx): readonly DoctorCheck[] {
    const mcpPath = join(ctx.homeDir, '.cline', 'data', 'settings', 'cline_mcp_settings.json');
    if (!existsSync(mcpPath)) return [{ name: 'cline:mcp', status: 'warn', detail: 'Not installed (experimental)' }];
    const has = readFileSync(mcpPath, 'utf8').includes('skill-orchestrator');
    return [{ name: 'cline:mcp', status: has ? 'ok' : 'warn', detail: has ? 'Configured (experimental)' : 'Not registered' }];
  },

  parseEvent: noopParse,
  formatOutput: noopFormat,
};

export const rooAdapter: HostAdapter = {
  id: 'roo',
  displayName: 'Roo Code (Experimental)',
  tier: 'experimental',
  capabilities: { hooks: false, mcp: true, rules: true, stopGate: false, requiresWorkspace: true },

  detect(ctx: AdapterContext): HostDetectResult {
    const ws = ctx.workspaceDir ? resolve(ctx.workspaceDir) : undefined;
    const mcpPath = ws ? join(ws, '.roo', 'mcp.json') : undefined;
    let installed = false;
    if (mcpPath && existsSync(mcpPath)) {
      try {
        installed = readFileSync(mcpPath, 'utf8').includes('skill-orchestrator');
      } catch {
        installed = false;
      }
    }
    return {
      host: 'roo',
      displayName: 'Roo Code (Experimental)',
      tier: 'experimental',
      detectedHost: existsSync(join(ctx.homeDir, '.roo')) || Boolean(mcpPath && existsSync(mcpPath)),
      installed,
      detail: installed && mcpPath ? mcpPath : 'Experimental adapter (requires --workspace <dir>)',
    };
  },

  planInstall(ctx: AdapterContext) {
    const ws = requireWorkspace(ctx, 'roo');
    const mcpPath = join(ws, '.roo', 'mcp.json');
    const rulePath = join(ctx.homeDir, '.roo', 'rules', 'skill-orchestrator.md');

    const cfg = readJsonStrict<Record<string, unknown>>(mcpPath, {});
    const servers =
      cfg.mcpServers && typeof cfg.mcpServers === 'object' && !Array.isArray(cfg.mcpServers)
        ? { ...(cfg.mcpServers as Record<string, unknown>) }
        : {};
    servers['skill-orchestrator'] = {
      command: 'node',
      args: [ctx.distMcpPath],
    };

    return {
      changes: [
        {
          path: mcpPath,
          action: existsSync(mcpPath) ? 'update' : 'create',
          description: `Register MCP server in ${mcpPath}`,
          content: `${JSON.stringify({ ...cfg, mcpServers: servers }, null, 2)}\n`,
        },
        {
          path: rulePath,
          action: existsSync(rulePath) ? 'update' : 'create',
          description: 'Write Roo Code rule at ~/.roo/rules/skill-orchestrator.md',
          content: `${buildMcpRulesMarkdown('Roo Code')}\n`,
        },
      ],
      notes: ['Experimental: Roo Code loads project-level MCP from <workspace>/.roo/mcp.json.'],
    };
  },

  planUninstall(ctx: AdapterContext) {
    const ws = requireWorkspace(ctx, 'roo');
    const mcpPath = join(ws, '.roo', 'mcp.json');
    const rulePath = join(ctx.homeDir, '.roo', 'rules', 'skill-orchestrator.md');
    const changes: FileChange[] = [];

    if (existsSync(mcpPath)) {
      const cfg = readJsonStrict<Record<string, unknown>>(mcpPath, {});
      if (cfg.mcpServers && typeof cfg.mcpServers === 'object' && !Array.isArray(cfg.mcpServers)) {
        const servers = { ...(cfg.mcpServers as Record<string, unknown>) };
        if ('skill-orchestrator' in servers) {
          delete servers['skill-orchestrator'];
          changes.push({
            path: mcpPath,
            action: 'update',
            description: `Remove skill-orchestrator from ${mcpPath}`,
            content: `${JSON.stringify({ ...cfg, mcpServers: servers }, null, 2)}\n`,
          });
        }
      }
    }
    if (existsSync(rulePath)) {
      changes.push({ path: rulePath, action: 'delete', description: 'Remove ~/.roo/rules/skill-orchestrator.md' });
    }
    return { changes, notes: [] };
  },

  install(ctx, options = {}): InstallResult {
    const plan = this.planInstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'roo', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  uninstall(ctx, options = {}): InstallResult {
    const plan = this.planUninstall(ctx);
    const { backups } = applyFileChanges(plan.changes, options);
    return { host: 'roo', dryRun: Boolean(options.dryRun), changes: plan.changes, backups, notes: plan.notes };
  },

  doctor(ctx): readonly DoctorCheck[] {
    if (!ctx.workspaceDir) return [{ name: 'roo:mcp', status: 'warn', detail: 'Pass --workspace <dir> to inspect .roo/mcp.json' }];
    const mcpPath = join(resolve(ctx.workspaceDir), '.roo', 'mcp.json');
    if (!existsSync(mcpPath)) return [{ name: 'roo:mcp', status: 'warn', detail: 'Not installed in workspace' }];
    const has = readFileSync(mcpPath, 'utf8').includes('skill-orchestrator');
    return [{ name: 'roo:mcp', status: has ? 'ok' : 'warn', detail: has ? 'Configured (experimental)' : 'Not registered' }];
  },

  parseEvent: noopParse,
  formatOutput: noopFormat,
};
