# Graph Report - skill-orchestrator  (2026-12-02)

## Corpus Check
- Corpus is ~23,547 words - fits in a single context window. You may not need a graph.

## Summary
- 350 nodes · 908 edges · 12 communities
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- CLI, Web Server & Host Installers
- Hook Runtime, Matcher & Reactive Core
- Config Store, Model Discovery & Tests
- Architecture Docs & User Guide
- Package Manifest & esbuild Pipeline
- MCP Stdio Server & UI Daemon Launcher
- Apple Liquid Glass Web UI Design
- GitHub Actions CI Workflow
- TypeScript Compiler Config
- Multi-Provider LLM Client
- Multi-Host Skill & Plugin Scanner
- Conductor Brand Logo Identity

## God Nodes (most connected - your core abstractions)
1. `startUiServer()` - 31 edges
2. `loadConfig()` - 21 edges
3. `handleAntigravityHook()` - 19 edges
4. `main()` - 18 edges
5. `resolveProvider()` - 17 edges
6. `orchestratePrompt()` - 17 edges
7. `discoverModels()` - 17 edges
8. `writeOut()` - 17 edges
9. `buildSkillIndex()` - 15 edges
10. `handleMcpRequest()` - 15 edges

## Surprising Connections (you probably didn't know these)
- `handleAntigravityHook()` --calls--> `loadConfig()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/config/store.ts
- `handleAntigravityHook()` --calls--> `buildSkillIndex()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/indexer/scanner.ts
- `handleAntigravityHook()` --calls--> `loadOrBuildSkillIndex()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/indexer/scanner.ts
- `handleAntigravityHook()` --calls--> `ensureUiDaemonRunning()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/ui/launcher.ts
- `handleAntigravityHook()` --calls--> `openBrowserUrl()`  [EXTRACTED]
  src/adapters/antigravity.ts → src/ui/launcher.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Four-Contour Orchestration Pipeline** — readme_contour_0_ecosystem_indexer, readme_contour_1_input_rewriter_router, readme_contour_2_tool_reaction, readme_contour_3_stop_gate [EXTRACTED 1.00]
- **Selectable Orchestration Modes** — readme_smart_autopilot, readme_full_autopilot, readme_confirm_always [EXTRACTED 1.00]

## Communities (12 total, 0 thin omitted)

### Community 0 - "CLI, Web Server & Host Installers"
Cohesion: 0.09
Nodes (51): installAntigravityPlugin(), installClaudeCodeHooks(), installCursorHooks(), appendRuleBlock(), buildUniversalRuleSnippet(), DetectedHost, detectInstalledHosts(), installUniversalMcpHost() (+43 more)

### Community 1 - "Hook Runtime, Matcher & Reactive Core"
Cohesion: 0.10
Nodes (49): AntigravityHookPayload, handleAntigravityHook(), isOpenWebUiPrompt(), ClaudeCursorHookPayload, handleClaudeCursorHook(), IndexedPlugin, IndexedSkill, IndexedSubagent (+41 more)

### Community 2 - "Config Store, Model Discovery & Tests"
Cohesion: 0.12
Nodes (30): DEFAULT_CACHE_DIR, DEFAULT_CONFIG, DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_PATH, defaultBaseUrlForKind(), detectProviderKind(), expandEnvValue(), findAgyBinary() (+22 more)

### Community 3 - "Architecture Docs & User Guide"
Cohesion: 0.09
Nodes (38): Antigravity CLI (agy) Provider, Bilingual RU/EN Skill Search, BM25 + RU/EN Pre-Filter, CLI Interface (dist/cli.js), Conductor LLM, ~/.config/skill-orchestrator/config.json, confirm_always Mode, Contour 0: Ecosystem Indexer (+30 more)

### Community 4 - "Package Manifest & esbuild Pipeline"
Cohesion: 0.06
Nodes (33): bin, skill-orchestrator, bugs, url, description, devDependencies, esbuild@^0.28.2, @types/node@^26.6.11 (+25 more)

### Community 5 - "MCP Stdio Server & UI Daemon Launcher"
Cohesion: 0.11
Nodes (21): ALL_TOOLS, ANTIGRAVITY_TOOLS, handleMcpRequest(), JsonRpcRequest, McpRequestOptions, okTool(), OPEN_WEB_UI_TOOL, ORCHESTRATOR_STATUS_TOOL (+13 more)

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
Cohesion: 0.32
Nodes (10): ResolvedProvider, callAgyCli(), callAnthropicApi(), callGeminiApi(), callLlmJson(), callOpenAiCompatibleApi(), execFileAsync, extractJsonObject() (+2 more)

### Community 10 - "Multi-Host Skill & Plugin Scanner"
Cohesion: 0.31
Nodes (10): DEFAULT_INDEX_PATH, buildSkillIndex(), extractTags(), inferAttachmentTriggers(), parseFrontmatter(), readJsonSafe(), scanAgentsDir(), ScanOptions (+2 more)

### Community 11 - "Conductor Brand Logo Identity"
Cohesion: 0.39
Nodes (8): Emerald Four-Point AI Sparkle Accents, Illuminated Golden Hexagon Core Hub, Code Tag Symbol (</>) Icon, Dark Navy, Gold, Ivory, and Emerald Palette, Orchestra Conductor Figure with Glowing Baton, Maestro Conducting Modular Skills Metaphor, Circular Ring of Seven Geometric Skill Icons, Skill Orchestrator Brand Logo

## Knowledge Gaps
- **12 isolated node(s):** `Paired Prompt Output (Original + Spec + Skills)`, `Signal Detector + Session Deduplication`, `full_autopilot Mode`, `confirm_always Mode`, `External LLM Providers (Gemini, OpenRouter, OpenAI, Anthropic, Groq, DeepSeek, Ollama)` (+7 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 100 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `startUiServer()` connect `CLI, Web Server & Host Installers` to `Hook Runtime, Matcher & Reactive Core`, `Config Store, Model Discovery & Tests`, `Multi-Host Skill & Plugin Scanner`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **What connects `Paired Prompt Output (Original + Spec + Skills)`, `Signal Detector + Session Deduplication`, `full_autopilot Mode` to the rest of the system?**
  _12 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `CLI, Web Server & Host Installers` be split into smaller, more focused modules?**
  _Cohesion score 0.09011776753712238 - nodes in this community are weakly interconnected._
- **Should `Hook Runtime, Matcher & Reactive Core` be split into smaller, more focused modules?**
  _Cohesion score 0.09739866908650938 - nodes in this community are weakly interconnected._
- **Should `Config Store, Model Discovery & Tests` be split into smaller, more focused modules?**
  _Cohesion score 0.1184939091915836 - nodes in this community are weakly interconnected._
- **Should `Architecture Docs & User Guide` be split into smaller, more focused modules?**
  _Cohesion score 0.08906882591093117 - nodes in this community are weakly interconnected._
- **Should `Package Manifest & esbuild Pipeline` be split into smaller, more focused modules?**
  _Cohesion score 0.06218487394957983 - nodes in this community are weakly interconnected._