export type OrchestratorMode = 'hint' | 'hint+rerank' | 'rewrite' | 'off';
export type RewritePolicy = 'smart' | 'full' | 'confirm';
export type LegacyOrchestratorMode = 'full_autopilot' | 'smart_autopilot' | 'confirm_always';
export type UiLanguage = 'auto' | 'ru' | 'en';

export type ProviderKind =
  | 'local'
  | 'agy'
  | 'gemini'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'deepseek'
  | 'ollama'
  | 'openai-compatible';

export interface OpenCodeModelEntry {
  readonly name?: string;
  readonly limit?: {
    readonly context?: number;
    readonly output?: number;
  };
}

export interface OpenCodeProviderConfig {
  readonly npm?: string;
  readonly name?: string;
  readonly options?: {
    readonly baseURL?: string;
    readonly apiKey?: string;
    readonly headers?: Readonly<Record<string, string>>;
  };
  readonly models?: Readonly<Record<string, OpenCodeModelEntry>>;
}

export interface StandardProviderConfig {
  readonly kind: ProviderKind;
  readonly name?: string;
  readonly apiKey?: string;
  readonly baseURL?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly models?: Readonly<Record<string, OpenCodeModelEntry>>;
}

export interface OrchestratorConfig {
  readonly configVersion: 2;
  readonly mode: OrchestratorMode;
  readonly rewritePolicy: RewritePolicy;
  readonly language: UiLanguage;
  readonly activeProvider: string;
  readonly activeModel: string;
  readonly stopGate: boolean;
  readonly reactiveOnShellError: boolean;
  readonly redactSecrets: boolean;
  readonly rerankTimeoutMs: number;
  readonly rewriteTimeoutMs: number;
  readonly timeoutMs: number;
  readonly showUserCard: boolean;
  readonly uiIdleTimeoutMinutes: number;
  readonly agyBinary?: string;
  readonly agyArgs?: readonly string[];
  readonly trustedWorkspaces: readonly string[];
  readonly pinnedSkills: readonly string[];
  readonly blockedSkills: readonly string[];
  readonly customSynonyms?: Readonly<Record<string, readonly string[]>>;
  readonly providers: Readonly<Record<string, StandardProviderConfig>>;
  /**
   * Legacy / OpenCode-compatible map retained as import compatibility alias.
   * Canonical storage is `providers`.
   */
  readonly provider?: Readonly<Record<string, OpenCodeProviderConfig>>;
}

export interface ResolvedProvider {
  readonly id: string;
  readonly kind: ProviderKind;
  readonly name: string;
  readonly apiKey?: string;
  readonly baseURL?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly declaredModels: readonly DiscoveredModel[];
  readonly agyBinary?: string;
  readonly agyArgs?: readonly string[];
}

export interface DiscoveredModel {
  readonly id: string;
  readonly name: string;
  readonly providerId: string;
  readonly source: 'api' | 'config' | 'agy' | 'local';
  readonly recommended: boolean;
}

export type SkillLifecycle = 'active' | 'deprecated' | 'experimental';

export interface IndexedSkill {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly path: string;
  readonly source: string;
  readonly host: string;
  readonly priority: number;
  readonly manualOnly: boolean;
  readonly untrustedWorkspace: boolean;
  readonly keywords: readonly string[];
  readonly tags: readonly string[];
  readonly conflictWith: readonly string[];
  readonly lifecycle: SkillLifecycle;
  readonly expiresAt?: string;
  readonly contentHash: string;
  readonly byteSize: number;
  readonly tokenEstimate: number;
  readonly attachmentTriggers: readonly string[];
}

export interface IndexedPlugin {
  readonly name: string;
  readonly dir: string;
  readonly description: string;
  readonly path: string;
  readonly mcpServers: readonly string[];
  readonly skillCount: number;
}

export interface IndexedSubagent {
  readonly name: string;
  readonly description: string;
  readonly source: string;
  readonly host: string;
  readonly path?: string;
}

export interface SkillConflict {
  readonly name: string;
  readonly sources: readonly { readonly id: string; readonly source: string; readonly path: string }[];
}

export interface SkillIndex {
  readonly version: 2;
  readonly builtAt: string;
  readonly registryHash: string;
  readonly fingerprint: string;
  readonly workspaceKey: string;
  readonly untrustedWorkspacesSkipped: readonly string[];
  readonly conflicts: readonly SkillConflict[];
  readonly skills: readonly IndexedSkill[];
  readonly plugins: readonly IndexedPlugin[];
  readonly subagents: readonly IndexedSubagent[];
}

export interface MatchedItem<T> {
  readonly item: T;
  readonly score: number;
  readonly reasons: readonly string[];
}

export interface RewriteResult {
  readonly routingId: string;
  readonly registryHash: string;
  readonly modeUsed: OrchestratorMode;
  readonly rewrittenPrompt?: string;
  readonly intentCategory: string;
  readonly needsClarification: boolean;
  readonly clarifyingQuestions: readonly string[];
  readonly selectedSkills: readonly {
    readonly id: string;
    readonly name: string;
    readonly path: string;
    readonly reason: string;
    readonly untrustedWorkspace: boolean;
  }[];
  readonly manualCommandHints: readonly {
    readonly name: string;
    readonly description: string;
  }[];
  readonly cancelledSkills: readonly string[];
  readonly dedupedOutSkills: readonly string[];
  readonly selectedPluginsMcp: readonly {
    readonly name: string;
    readonly reason: string;
  }[];
  readonly selectedSubagents: readonly {
    readonly name: string;
    readonly reason: string;
  }[];
  readonly missingCapabilityQuery: string | null;
  readonly usedLlm: boolean;
  readonly fallbackReason?: string;
  readonly providerUsed: string;
  readonly modelUsed: string;
  readonly latencyMs: number;
}
