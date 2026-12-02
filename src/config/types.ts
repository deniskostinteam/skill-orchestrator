export type OrchestratorMode = 'full_autopilot' | 'smart_autopilot' | 'confirm_always';

export type ProviderKind =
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
  readonly $schema?: string;
  readonly mode: OrchestratorMode;
  readonly activeProvider: string;
  readonly activeModel: string;
  readonly stopGate: boolean;
  readonly reactiveLlm: boolean;
  readonly timeoutMs: number;
  readonly showUserCard: boolean;
  readonly agyBinary?: string;
  readonly uiBindHost?: 'auto' | '127.0.0.1' | '0.0.0.0';
  readonly uiPublicUrl?: string;
  readonly uiAccessToken?: string;
  readonly providers: Readonly<Record<string, StandardProviderConfig>>;
  /**
   * OpenCode-compatible custom provider map:
   * {
   *   "provider": {
   *     "custom-id": {
   *       "npm": "@ai-sdk/openai-compatible",
   *       "name": "Custom Gateway",
   *       "options": { "baseURL": "https://.../v1", "apiKey": "sk-YOUR_API_KEY_HERE" },
   *       "models": { "model-id": { "name": "Model Name" } }
   *     }
   *   }
   * }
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
}

export interface DiscoveredModel {
  readonly id: string;
  readonly name: string;
  readonly providerId: string;
  readonly source: 'api' | 'config' | 'agy';
  readonly recommended: boolean;
}

export interface IndexedSkill {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly path: string;
  readonly source: string;
  readonly host: string;
  readonly priority: number;
  readonly manualOnly: boolean;
  readonly tags: readonly string[];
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
  readonly path?: string;
}

export interface SkillIndex {
  readonly version: number;
  readonly builtAt: string;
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
  readonly rewrittenPrompt: string;
  readonly intentCategory: string;
  readonly needsClarification: boolean;
  readonly clarifyingQuestions: readonly string[];
  readonly selectedSkills: readonly {
    readonly name: string;
    readonly path: string;
    readonly reason: string;
  }[];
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
  readonly providerUsed: string;
  readonly modelUsed: string;
  readonly latencyMs: number;
}
