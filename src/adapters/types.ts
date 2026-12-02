export type HostId =
  | 'antigravity'
  | 'claude-code'
  | 'opencode'
  | 'codex'
  | 'cursor'
  | 'vscode'
  | 'cline'
  | 'roo';

export type HostTier = 'verified' | 'experimental';

export interface HostCapabilities {
  readonly hooks: boolean;
  readonly mcp: boolean;
  readonly rules: boolean;
  readonly stopGate: boolean;
  readonly requiresWorkspace: boolean;
}

export type HostEvent =
  | {
      readonly kind: 'session_start';
      readonly conversationId: string;
      readonly workspacePaths: readonly string[];
    }
  | {
      readonly kind: 'user_prompt';
      readonly conversationId: string;
      readonly prompt: string;
      readonly workspacePaths: readonly string[];
    }
  | {
      readonly kind: 'post_tool_use';
      readonly conversationId: string;
      readonly tool: 'shell' | 'edit' | 'other';
      readonly command?: string;
      readonly exitCode?: number;
      readonly outputSnippet?: string;
      readonly editedFiles?: readonly string[];
      readonly workspacePaths: readonly string[];
    }
  | {
      readonly kind: 'stop';
      readonly conversationId: string;
      readonly workspacePaths: readonly string[];
    }
  | {
      readonly kind: 'unknown';
    };

export interface OrchestratorOutput {
  readonly additionalContext?: string;
  readonly userMessage?: string;
  readonly blockStop?: boolean;
  readonly stopReason?: string;
}

export interface FileChange {
  readonly path: string;
  readonly action: 'create' | 'update' | 'delete';
  readonly description: string;
  readonly content?: string;
}

export interface InstallResult {
  readonly host: HostId;
  readonly dryRun: boolean;
  readonly changes: readonly FileChange[];
  readonly backups: readonly string[];
  readonly notes: readonly string[];
}

export interface DoctorCheck {
  readonly name: string;
  readonly status: 'ok' | 'warn' | 'fail';
  readonly detail: string;
}

export interface HostDetectResult {
  readonly host: HostId;
  readonly displayName: string;
  readonly tier: HostTier;
  readonly detectedHost: boolean;
  readonly installed: boolean;
  readonly detail: string;
}

export interface AdapterContext {
  readonly homeDir: string;
  readonly packageRoot: string;
  readonly workspaceDir?: string;
  readonly distHookPath: string;
  readonly distMcpPath: string;
  readonly distCliPath: string;
}

export interface HostAdapter {
  readonly id: HostId;
  readonly displayName: string;
  readonly tier: HostTier;
  readonly capabilities: HostCapabilities;
  detect(ctx: AdapterContext): HostDetectResult;
  planInstall(ctx: AdapterContext): { readonly changes: readonly FileChange[]; readonly notes: readonly string[] };
  planUninstall(ctx: AdapterContext): { readonly changes: readonly FileChange[]; readonly notes: readonly string[] };
  install(ctx: AdapterContext, options?: { readonly dryRun?: boolean }): InstallResult;
  uninstall(ctx: AdapterContext, options?: { readonly dryRun?: boolean }): InstallResult;
  doctor(ctx: AdapterContext): readonly DoctorCheck[];
  parseEvent(raw: Record<string, unknown>): HostEvent;
  formatOutput(event: HostEvent, output: OrchestratorOutput): Record<string, unknown>;
}
