# Graph Report - skill-orchestrator  (2026-12-02)

## Corpus Check
- 30 files · ~26,112 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 3)

## Summary
- 364 nodes · 959 edges · 13 communities
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `42e440d1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- cli.ts
- Hook Runtime, Matcher & Reactive Core
- Config Store, Model Discovery & Tests
- Architecture Docs & User Guide
- Package Manifest & esbuild Pipeline
- ui/server.ts
- Apple Liquid Glass Web UI Design
- GitHub Actions CI Workflow
- TypeScript Compiler Config
- Multi-Provider LLM Client
- scanner.ts
- Conductor Brand Logo Identity
- config-and-discovery.test.ts

## God Nodes (most connected - your core abstractions)
1. `startUiServer()` - 38 edges
2. `loadConfig()` - 25 edges
3. `main()` - 20 edges
4. `handleAntigravityHook()` - 19 edges
5. `resolveProvider()` - 17 edges
6. `writeOut()` - 17 edges
7. `orchestratePrompt()` - 17 edges
8. `discoverModels()` - 17 edges
9. `handleMcpRequest()` - 16 edges
10. `buildSkillIndex()` - 15 edges

## Surprising Connections (you probably didn't know these)
- `handleAntigravityHook()` --calls--> `loadConfig()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/config/store.ts
- `handleAntigravityHook()` --calls--> `formatUserCardMarkdown()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/core/rewriter.ts
- `handleAntigravityHook()` --calls--> `buildSkillIndex()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/indexer/scanner.ts
- `handleAntigravityHook()` --calls--> `ensureUiDaemonRunning()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/ui/launcher.ts
- `installAntigravityPlugin()` --calls--> `resolveUiEndpointInfo()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/ui/launcher.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Four-Contour Orchestration Pipeline** — readme_contour_0_ecosystem_indexer, readme_contour_1_input_rewriter_router, readme_contour_2_tool_reaction, readme_contour_3_stop_gate [EXTRACTED 1.00]
- **Selectable Orchestration Modes** — readme_smart_autopilot, readme_full_autopilot, readme_confirm_always [EXTRACTED 1.00]

## Communities (13 total, 0 thin omitted)

### Community 0 - "cli.ts"
Cohesion: 0.12
Nodes (43): detectInstalledHosts(), cmdImportOpenCode(), cmdIndex(), cmdInitInteractive(), cmdInstall(), cmdMode(), cmdModels(), cmdStatus() (+35 more)

### Community 1 - "Hook Runtime, Matcher & Reactive Core"
Cohesion: 0.11
Nodes (43): AntigravityHookPayload, handleAntigravityHook(), isOpenWebUiPrompt(), ClaudeCursorHookPayload, handleClaudeCursorHook(), OrchestratorConfig, SkillIndex, isTrivialOrConfirmationPrompt() (+35 more)

### Community 2 - "Config Store, Model Discovery & Tests"
Cohesion: 0.15
Nodes (28): DEFAULT_CACHE_DIR, DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_PATH, DEFAULT_INDEX_PATH, defaultBaseUrlForKind(), detectProviderKind(), expandEnvValue(), findAgyBinary() (+20 more)

### Community 3 - "Architecture Docs & User Guide"
Cohesion: 0.09
Nodes (38): Antigravity CLI (agy) Provider, Bilingual RU/EN Skill Search, BM25 + RU/EN Pre-Filter, CLI Interface (dist/cli.js), Conductor LLM, ~/.config/skill-orchestrator/config.json, confirm_always Mode, Contour 0: Ecosystem Indexer (+30 more)

### Community 4 - "Package Manifest & esbuild Pipeline"
Cohesion: 0.07
Nodes (30): bin, skill-orchestrator, bugs, url, description, devDependencies, esbuild@^0.28.2, @types/node@^26.6.11 (+22 more)

### Community 5 - "ui/server.ts"
Cohesion: 0.12
Nodes (24): installAntigravityPlugin(), installClaudeCodeHooks(), installCursorHooks(), listConfiguredProviderIds(), maskSecret(), formatUserCardMarkdown(), buildSafeState(), bundleMtimeMs (+16 more)

### Community 6 - "Apple Liquid Glass Web UI Design"
Cohesion: 0.15
Nodes (18): Active Runtime Pill (agy / gemini-4-hydrogen-low · smart_autopilot), Two-Column Floating Glass Card Layout, Config Path Indicator (~/.config/skill-orchestrator/config.json), Connect API Key or Gateway Panel (Подключить API-ключ или шлюз), Connected Providers Panel (Подключённые провайдеры), Floating Header Status Bar, Apple Liquid Glass and Tesla Minimalist UI Design, Localhost Binding and Permission Badge (127.0.0.1 · 0600) (+10 more)

### Community 7 - "GitHub Actions CI Workflow"
Cohesion: 0.11
Nodes (18): jobs, test, node-version, name, on, pull_request, push, branches (+10 more)

### Community 8 - "TypeScript Compiler Config"
Cohesion: 0.12
Nodes (15): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution, noEmit, noUncheckedIndexedAccess (+7 more)

### Community 9 - "Multi-Provider LLM Client"
Cohesion: 0.28
Nodes (10): ResolvedProvider, callAgyCli(), callAnthropicApi(), callGeminiApi(), callLlmJson(), callOpenAiCompatibleApi(), execFileAsync, extractJsonObject() (+2 more)

### Community 10 - "scanner.ts"
Cohesion: 0.11
Nodes (28): IndexedPlugin, IndexedSkill, IndexedSubagent, MatchedItem, OpenCodeModelEntry, OpenCodeProviderConfig, OrchestratorMode, RewriteResult (+20 more)

### Community 11 - "Conductor Brand Logo Identity"
Cohesion: 0.39
Nodes (8): Emerald Four-Point AI Sparkle Accents, Illuminated Golden Hexagon Core Hub, Code Tag Symbol (</>) Icon, Dark Navy, Gold, Ivory, and Emerald Palette, Orchestra Conductor Figure with Glowing Baton, Maestro Conducting Modular Skills Metaphor, Circular Ring of Seven Geometric Skill Icons, Skill Orchestrator Brand Logo

### Community 12 - "config-and-discovery.test.ts"
Cohesion: 0.14
Nodes (12): buildTests, common, entries, appendRuleBlock(), buildUniversalRuleSnippet(), DetectedHost, installUniversalMcpHost(), readJsonOrEmpty() (+4 more)

## Knowledge Gaps
- **12 isolated node(s):** `Dark Navy, Gold, Ivory, and Emerald Palette`, `confirm_always Mode`, `full_autopilot Mode`, `External LLM Providers (Gemini, OpenRouter, OpenAI, Anthropic, Groq, DeepSeek, Ollama)`, `Paired Prompt Output (Original + Spec + Skills)` (+7 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 99 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `esbuild` connect `Package Manifest & esbuild Pipeline` to `config-and-discovery.test.ts`?**
  _High betweenness centrality (0.106) - this node is a cross-community bridge._
- **What connects `Dark Navy, Gold, Ivory, and Emerald Palette`, `confirm_always Mode`, `full_autopilot Mode` to the rest of the system?**
  _12 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `cli.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1196808510638298 - nodes in this community are weakly interconnected._
- **Why does `startUiServer()` connect `ui/server.ts` to `cli.ts`, `Hook Runtime, Matcher & Reactive Core`, `Config Store, Model Discovery & Tests`, `scanner.ts`, `config-and-discovery.test.ts`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **Should `Hook Runtime, Matcher & Reactive Core` be split into smaller, more focused modules?**
  _Cohesion score 0.10901960784313726 - nodes in this community are weakly interconnected._
- **Should `Config Store, Model Discovery & Tests` be split into smaller, more focused modules?**
  _Cohesion score 0.14838709677419354 - nodes in this community are weakly interconnected._
- **Should `Architecture Docs & User Guide` be split into smaller, more focused modules?**
  _Cohesion score 0.08906882591093117 - nodes in this community are weakly interconnected._