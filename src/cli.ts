import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { installAntigravityPlugin } from './adapters/antigravity.js';
import { installClaudeCodeHooks, installCursorHooks } from './adapters/claude-cursor.js';
import {
  detectInstalledHosts,
  installUniversalMcpHost,
  type SupportedHost,
} from './adapters/universal-mcp.js';
import {
  defaultBaseUrlForKind,
  detectProviderKind,
  ensureUiAccessToken,
  getConfigPath,
  importOpenCodeProviders,
  isValidMode,
  listConfiguredProviderIds,
  loadConfig,
  maskSecret,
  mergeConfig,
  resolveProvider,
  saveConfig,
} from './config/store.js';
import type { OrchestratorMode } from './config/types.js';
import { formatSystemInstruction, formatUserCardMarkdown, orchestratePrompt } from './core/rewriter.js';
import { buildSkillIndex, loadOrBuildSkillIndex } from './indexer/scanner.js';
import { startMcpStdioServer } from './mcp/server.js';
import { discoverModels, discoverModelsFromProvider } from './providers/discovery.js';
import {
  ensureUiDaemonRunning,
  openBrowserUrl,
  resolveUiEndpointInfo,
  stopExistingUiDaemonIfAny,
} from './ui/launcher.js';
import { startUiServer } from './ui/server.js';
import { writeErr, writeOut } from './utils/io.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function getDistPath(filename: 'hook.js' | 'mcp.js'): string {
  return join(__dirname, filename);
}

function getFlag(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

function getAllFlags(args: readonly string[], flag: string): readonly string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && args[i + 1]) {
      out.push(args[i + 1]!);
    }
  }
  return out;
}

function printHelp(): void {
  writeOut(`skill-orchestrator v1.0.0 — Cross-platform AI Skill, Plugin & Prompt Orchestrator

Usage:
  skill-orchestrator init | config                  Interactive setup wizard (API key, live model discovery, mode, host install)
  skill-orchestrator ui [--port 4789] [--open] [--daemon]  Start local/remote Web Settings Panel (auto token auth on remote servers)
  skill-orchestrator ui-url [--rotate-token]        Print 1-click authenticated Web UI URL (and optionally rotate access token)
  skill-orchestrator status                         Show active mode, provider, model, and index counts
  skill-orchestrator mode <mode>                    Switch mode: full_autopilot | smart_autopilot | confirm_always
  skill-orchestrator models [options]               Discover available models for a provider or API key
      --provider <id>                               Configured provider ID (e.g. agy, gemini, openrouter, custom OpenCode id)
      --key <api-key>                               Test a raw API key directly
      --base-url <url>                              Optional OpenAI-compatible base URL
  skill-orchestrator import-opencode <file.json>    Import OpenCode-format "provider" block into ~/.config/skill-orchestrator/config.json (0600)
  skill-orchestrator index                          Rebuild local index across all installed hosts & plugins
  skill-orchestrator test-prompt "<text>" [opts]    Dry-run prompt rewriting + skill/plugin routing
      --attachment <file>                           Optional attachment name/path (repeatable)
      --no-llm                                      Force local BM25 fallback without calling LLM
  skill-orchestrator install --host <host|all>      Install into antigravity | claude-code | cursor | opencode | vscode | cline | roo | codex | all
  skill-orchestrator mcp                            Start stdio JSON-RPC MCP server
`);
}

async function cmdStatus(): Promise<void> {
  const config = loadConfig();
  const provider = resolveProvider(config);
  const index = loadOrBuildSkillIndex();
  const hosts = detectInstalledHosts();
  const detectedNames = hosts.filter((h) => h.detected).map((h) => h.host).join(', ') || '(none)';

  writeOut(`Skill Orchestrator Status`);
  writeOut(`  Config file:      ${getConfigPath()}`);
  writeOut(`  Mode:             ${config.mode}`);
  writeOut(`  Active provider:  ${provider.id} (${provider.name}, kind=${provider.kind})`);
  writeOut(`  Active model:     ${config.activeModel}`);
  writeOut(`  API key:          ${provider.kind === 'agy' ? '(zero-key via agy CLI)' : maskSecret(provider.apiKey)}`);
  writeOut(`  Stop gate:        ${config.stopGate ? 'enabled' : 'disabled'}`);
  writeOut(`  Configured provs: ${listConfiguredProviderIds(config).join(', ')}`);
  writeOut(`  Indexed items:    ${index.skills.length} skills, ${index.plugins.length} plugins, ${index.subagents.length} subagents`);
  writeOut(`  Detected hosts:   ${detectedNames}`);
}

async function cmdMode(args: readonly string[]): Promise<void> {
  const target = args[0] || '';
  if (!isValidMode(target)) {
    writeErr(`Invalid mode "${target}". Choose one of: full_autopilot | smart_autopilot | confirm_always`);
    process.exitCode = 1;
    return;
  }
  const updated = mergeConfig(loadConfig(), { mode: target as OrchestratorMode });
  const saved = saveConfig(updated);
  writeOut(`Mode updated to "${target}" in ${saved}`);
}

async function cmdModels(args: readonly string[]): Promise<void> {
  const config = loadConfig();
  const rawKey = getFlag(args, '--key');
  const rawBaseUrl = getFlag(args, '--base-url');
  const providerArg = getFlag(args, '--provider');

  const result = rawKey || rawBaseUrl
    ? await discoverModels({
        apiKey: rawKey,
        baseURL: rawBaseUrl,
        providerId: providerArg,
      })
    : await discoverModelsFromProvider(resolveProvider(config, providerArg));

  writeOut(`Provider: ${result.providerId} (kind=${result.kind})`);
  if (result.warning) {
    writeErr(`Warning: ${result.warning}`);
  }
  if (result.models.length === 0) {
    writeOut('No models discovered.');
    return;
  }
  writeOut(`Discovered ${result.models.length} model(s):`);
  for (const m of result.models.slice(0, 40)) {
    const tag = m.recommended ? ' [recommended-fast]' : '';
    writeOut(`  - ${m.id}  (${m.name}) [${m.source}]${tag}`);
  }
  if (result.models.length > 40) {
    writeOut(`  ... and ${result.models.length - 40} more`);
  }
}

async function cmdImportOpenCode(args: readonly string[]): Promise<void> {
  const sourceFile = args[0];
  if (!sourceFile) {
    writeErr('Usage: skill-orchestrator import-opencode <path-to-opencode-config.json>');
    process.exitCode = 1;
    return;
  }
  const { importedIds, configPath } = importOpenCodeProviders(sourceFile);
  writeOut(`Imported ${importedIds.length} provider(s) [${importedIds.join(', ')}] into ${configPath} (mode 0600).`);
}

async function cmdIndex(): Promise<void> {
  const index = buildSkillIndex({ forceRebuild: true });
  writeOut(
    `Index built: ${index.skills.length} skills, ${index.plugins.length} plugins, ${index.subagents.length} subagents.`,
  );
  const bySource = new Map<string, number>();
  for (const s of index.skills) {
    bySource.set(s.source, (bySource.get(s.source) ?? 0) + 1);
  }
  for (const [src, count] of Array.from(bySource.entries()).sort((a, b) => b[1] - a[1])) {
    writeOut(`  - ${src}: ${count}`);
  }
}

async function cmdTestPrompt(args: readonly string[]): Promise<void> {
  const attachments = getAllFlags(args, '--attachment');
  const disableLlm = args.includes('--no-llm');
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--attachment') {
      i++;
      continue;
    }
    if (a.startsWith('--')) continue;
    positional.push(a);
  }
  const prompt = positional.join(' ').trim();
  if (!prompt) {
    writeErr('Usage: skill-orchestrator test-prompt "<your request>" [--attachment file.png] [--no-llm]');
    process.exitCode = 1;
    return;
  }

  const config = loadConfig();
  const index = loadOrBuildSkillIndex();
  const res = await orchestratePrompt({
    prompt,
    attachments,
    config,
    index,
    disableLlm,
  });

  writeOut('=== USER CARD (UI PREVIEW) ===');
  writeOut(formatUserCardMarkdown(res, config));
  writeOut('\n=== SYSTEM INSTRUCTION (TO AGENT) ===');
  writeOut(formatSystemInstruction(prompt, res, config));
}

function installSingleHost(host: SupportedHost): void {
  const hookPath = getDistPath('hook.js');
  const mcpPath = getDistPath('mcp.js');

  if (host === 'antigravity') {
    const res = installAntigravityPlugin({ hookScriptPath: hookPath, mcpScriptPath: mcpPath });
    writeOut(`Installed Antigravity plugin at ${res.pluginDir} (${res.files.length} files).`);
    return;
  }
  if (host === 'claude-code') {
    const file = installClaudeCodeHooks({ hookScriptPath: hookPath });
    writeOut(`Installed Claude Code hooks into ${file}.`);
    return;
  }
  if (host === 'cursor') {
    const file = installCursorHooks({ hookScriptPath: hookPath });
    writeOut(`Installed Cursor hooks into ${file}.`);
    return;
  }
  const res = installUniversalMcpHost({ host, mcpScriptPath: mcpPath });
  writeOut(`Installed ${host} MCP config (${res.configFiles.join(', ')}) and rule (${res.ruleFile}).`);
}

async function cmdInstall(args: readonly string[]): Promise<void> {
  const hostArg = getFlag(args, '--host') || 'antigravity';
  let installedAntigravity = false;
  if (hostArg === 'all') {
    const detected = detectInstalledHosts().filter((h) => h.detected);
    if (detected.length === 0) {
      writeOut('No supported hosts detected; installing Antigravity plugin by default.');
      installSingleHost('antigravity');
      installedAntigravity = true;
    } else {
      for (const h of detected) {
        installSingleHost(h.host);
        if (h.host === 'antigravity') installedAntigravity = true;
      }
    }
  } else {
    const allowed: readonly SupportedHost[] = [
      'antigravity',
      'claude-code',
      'cursor',
      'opencode',
      'vscode',
      'cline',
      'roo',
      'codex',
    ];
    if (!allowed.includes(hostArg as SupportedHost)) {
      writeErr(`Unknown host "${hostArg}". Supported: ${allowed.join(', ')}, all`);
      process.exitCode = 1;
      return;
    }
    installSingleHost(hostArg as SupportedHost);
    installedAntigravity = hostArg === 'antigravity';
  }

  if (installedAntigravity && process.env.SKILL_ORCHESTRATOR_NO_DAEMON !== '1') {
    const ui = await ensureUiDaemonRunning({
      cliScriptPath: fileURLToPath(import.meta.url),
      restartIfStale: true,
    });
    if (ui.running) {
      writeOut(`Background Web UI ready at: ${ui.displayUrl}${ui.isRemote ? ' (token-protected remote mode)' : ''}`);
    }
  }
}

async function cmdInitInteractive(): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const current = loadConfig();
    writeOut('\n=== Skill Orchestrator Setup Wizard ===\n');

    writeOut('Select orchestration mode:');
    writeOut('  1) smart_autopilot  (Recommended: auto-run clear tasks, ask clarifying questions on vague ones)');
    writeOut('  2) full_autopilot   (Always rewrite & run immediately)');
    writeOut('  3) confirm_always   (Always show rewritten brief and wait for confirmation)');
    const modePick = (await rl.question(`Mode [1-3, current=${current.mode}]: `)).trim();
    const mode: OrchestratorMode =
      modePick === '2' ? 'full_autopilot' : modePick === '3' ? 'confirm_always' : modePick === '1' ? 'smart_autopilot' : current.mode;

    writeOut('\nChoose LLM provider for prompt rewriting:');
    writeOut('  1) agy (Zero-key Antigravity CLI, gemini-4-hydrogen-low)');
    writeOut('  2) API key (Auto-detect Gemini / OpenRouter / OpenAI / Anthropic / Groq + live model discovery)');
    writeOut('  3) Custom OpenAI-compatible gateway (Base URL + API key + manual/live models)');
    const provPick = (await rl.question('Provider [1-3, default=1]: ')).trim() || '1';

    let activeProvider = current.activeProvider;
    let activeModel = current.activeModel;
    const providers = { ...current.providers };
    const customProviders = { ...(current.provider ?? {}) };

    if (provPick === '1') {
      activeProvider = 'agy';
      const disc = await discoverModels({ kind: 'agy' });
      activeModel = disc.models.find((m) => m.id === 'gemini-4-hydrogen-low')?.id || disc.models[0]?.id || 'gemini-4-hydrogen-low';
      writeOut(`Using agy CLI model: ${activeModel}`);
    } else if (provPick === '2') {
      const apiKey = (await rl.question('Enter API key (stored locally with mode 0600): ')).trim();
      const kind = detectProviderKind(apiKey);
      writeOut(`Detected provider: ${kind}. Querying available models...`);
      const disc = await discoverModels({ kind, apiKey });
      if (disc.warning) writeErr(disc.warning);
      disc.models.slice(0, 15).forEach((m, i) => {
        writeOut(`  ${i + 1}) ${m.id}${m.recommended ? ' [fast]' : ''}`);
      });
      const idxStr = (await rl.question('Pick model number or type exact model ID [1]: ')).trim() || '1';
      const asNum = Number(idxStr);
      activeModel =
        Number.isInteger(asNum) && asNum >= 1 && asNum <= disc.models.length
          ? disc.models[asNum - 1]!.id
          : idxStr;
      activeProvider = kind;
      providers[kind] = { kind, apiKey, baseURL: defaultBaseUrlForKind(kind) };
    } else {
      const id = (await rl.question('Provider ID (e.g. custom-gateway): ')).trim() || 'custom';
      const baseURL = (await rl.question('Base URL (e.g. https://gateway.example/v1): ')).trim();
      const apiKey = (await rl.question('API key (or ${ENV_VAR}): ')).trim();
      const disc = await discoverModels({ providerId: id, kind: 'openai-compatible', baseURL, apiKey });
      if (disc.models.length > 0) {
        writeOut(`Discovered ${disc.models.length} models from ${baseURL}:`);
        disc.models.slice(0, 15).forEach((m, i) => writeOut(`  ${i + 1}) ${m.id}`));
        const pick = (await rl.question('Pick number or enter model ID [1]: ')).trim() || '1';
        const asNum = Number(pick);
        activeModel = Number.isInteger(asNum) && asNum >= 1 && asNum <= disc.models.length ? disc.models[asNum - 1]!.id : pick;
      } else {
        if (disc.warning) writeErr(disc.warning);
        activeModel = (await rl.question('Enter model ID manually: ')).trim();
      }
      activeProvider = id;
      customProviders[id] = {
        npm: '@ai-sdk/openai-compatible',
        name: id,
        options: { baseURL, apiKey },
        models: activeModel ? { [activeModel]: { name: activeModel } } : {},
      };
    }

    const updated = mergeConfig(current, {
      mode,
      activeProvider,
      activeModel,
      providers,
      provider: customProviders,
    });
    const savedPath = saveConfig(updated);
    writeOut(`\nSaved configuration securely (0600) to ${savedPath}`);

    const hosts = detectInstalledHosts();
    const detected = hosts.filter((h) => h.detected);
    writeOut(`\nDetected installed AI hosts: ${detected.map((h) => h.host).join(', ') || 'none'}`);
    const installChoice = (await rl.question('Install into all detected hosts now? [Y/n]: ')).trim().toLowerCase();
    if (installChoice !== 'n') {
      for (const h of detected) {
        installSingleHost(h.host);
      }
    }
    const idx = buildSkillIndex({ forceRebuild: true });
    writeOut(`Indexed ${idx.skills.length} skills, ${idx.plugins.length} plugins, ${idx.subagents.length} subagents. Done!`);
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'help';
  const rest = args.slice(1);

  try {
    switch (cmd) {
      case 'init':
      case 'config':
        await cmdInitInteractive();
        break;
      case 'ui-url': {
        const portFlag = getFlag(rest, '--port');
        const port = portFlag ? Number(portFlag) : 4789;
        const resolvedPort = Number.isFinite(port) ? port : 4789;
        if (rest.includes('--rotate-token')) {
          ensureUiAccessToken(undefined, true);
          await stopExistingUiDaemonIfAny(resolvedPort);
        }
        const ui = await ensureUiDaemonRunning({
          port: resolvedPort,
          cliScriptPath: fileURLToPath(import.meta.url),
          restartIfStale: true,
        });
        writeOut(ui.browserUrl);
        break;
      }
      case 'ui':
      case 'web': {
        const portFlag = getFlag(rest, '--port');
        const port = portFlag ? Number(portFlag) : 4789;
        const resolvedPort = Number.isFinite(port) ? port : 4789;
        const endpoint = resolveUiEndpointInfo({ port: resolvedPort });
        const hostFlag = getFlag(rest, '--host') || endpoint.bindHost;
        const shouldOpen = rest.includes('--open');
        const isDaemon = rest.includes('--daemon');
        const isForegroundSpawn = rest.includes('--foreground');

        if (isDaemon) {
          const res = await ensureUiDaemonRunning({
            port: resolvedPort,
            host: hostFlag,
            cliScriptPath: fileURLToPath(import.meta.url),
            restartIfStale: true,
          });
          if (shouldOpen && !res.isRemote) {
            openBrowserUrl(res.url);
          }
          writeOut(`Skill Orchestrator Web UI daemon running at: ${res.displayUrl}`);
          if (res.isRemote) {
            writeOut(`Run "skill-orchestrator ui-url" to print your 1-click authenticated link.`);
          }
          break;
        }

        if (!isForegroundSpawn) {
          await stopExistingUiDaemonIfAny(resolvedPort);
        }

        const running = await startUiServer({
          port: resolvedPort,
          host: hostFlag,
          distDir: __dirname,
        });
        if (shouldOpen && !endpoint.isRemote) {
          openBrowserUrl(running.url);
        }
        writeOut(`Skill Orchestrator Web Settings Panel is running at:`);
        writeOut(`  ${hostFlag === '0.0.0.0' ? endpoint.displayUrl : running.url}`);
        if (hostFlag === '0.0.0.0') {
          writeOut(`Token auth enabled. Run "skill-orchestrator ui-url" to print your 1-click link.`);
        }
        writeOut(`Press Ctrl+C to stop.`);
        break;
      }
      case 'status':
        await cmdStatus();
        break;
      case 'mode':
        await cmdMode(rest);
        break;
      case 'models':
        await cmdModels(rest);
        break;
      case 'import-opencode':
        await cmdImportOpenCode(rest);
        break;
      case 'index':
        await cmdIndex();
        break;
      case 'test-prompt':
        await cmdTestPrompt(rest);
        break;
      case 'install':
        await cmdInstall(rest);
        break;
      case 'mcp':
        startMcpStdioServer();
        break;
      default:
        printHelp();
        break;
    }
  } catch (err) {
    writeErr(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

void main();
