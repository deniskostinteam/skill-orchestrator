import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { buildAdapterContext, detectAllHosts, getAdapter, listAdapters } from './adapters/registry.js';
import {
  CANONICAL_PROVIDER_URLS,
  defaultBaseUrlForKind,
  detectProviderKind,
  getConfigPath,
  isCanonicalLockedKind,
  loadConfigStrict,
  mergeConfig,
  normalizeModeInput,
  resolveProvider,
  saveConfig,
  trustWorkspace,
  untrustWorkspace,
} from './config/store.js';
import type { ProviderKind } from './config/types.js';
import { matchCatalog } from './core/matcher.js';
import { orchestratePrompt } from './core/rewriter.js';
import { readRecentDiagLogs } from './core/session-store.js';
import {
  buildSkillIndex,
  detectSkillChanges,
  getWorkspaceIndexCachePath,
  lintSkills,
  loadOrBuildSkillIndex,
} from './indexer/scanner.js';
import { handleMcpRequest } from './mcp/server.js';
import { discoverModelsFromProvider } from './providers/discovery.js';
import {
  clearUiDaemonRecord,
  detectSshSession,
  isLoopbackHost,
  isVerifiedDaemonRunning,
  openBrowserBestEffort,
  writeUiDaemonRecord,
} from './ui/launcher.js';
import { startUiServer } from './ui/server.js';
import { readStdin, writeErr, writeOut } from './utils/io.js';

const VERSION = '2.0.0';

function printHelp(): void {
  writeOut(`Skill Orchestrator v${VERSION} — Local-first BM25F skill router & MCP catalog

Usage:
  skill-orchestrator <command> [options]

Commands:
  init                                  Interactive setup (mode & optional API provider)
  install --host <id> [--dry-run] [--workspace <dir>]
                                        Install adapter for a host (antigravity, claude-code,
                                        opencode, codex, cursor, vscode, cline, roo)
  uninstall --host <id> [--dry-run] [--workspace <dir>]
                                        Cleanly remove host adapter files & config entries
  doctor [--workspace <dir>] [--json]   Inspect config, index, trust, and host health
  status [--json]                       Show active mode, provider, and index stats
  mode <hint|hint+rerank|rewrite|off> [--policy <smart|full|confirm>]
                                        Switch routing mode (default: hint)
  trust [dir]                           Approve workspace-local SKILL.md files (default: .)
  untrust [dir]                         Revoke workspace trust (default: .)
  index [--force] [--show-conflicts]    Build or inspect local skill index
  changes                               Show added/removed/modified skills since last cache
  check [--json]                        Lint indexed SKILL.md files (sizes, conflicts, expiry)
  search <query> [--limit N]            Run local BM25F search across skills/plugins/agents
  test-prompt <text> [--cwd <dir>] [--no-llm] [--json]
                                        Simulate full routing pipeline on a prompt
  mcp-test <tool> [json-args]           Execute a read-only MCP tool locally
  eval [--file <queries.json>]          Run routing precision@3 & recall@5 evaluation
  bench [--skills N] [--runs N]         Run synthetic latency benchmark (p50/p95 ms)
  logs [--limit N]                      Show recent diagnostic log entries
  ui [--port 4789] [--host 127.0.0.1] [--allow-remote-http] [--open]
                                        Start on-demand Web UI with one-time login ticket
  ui-url                                Show running Web UI status (or how to start it)
  models [--provider <id>] [--key-stdin]
                                        Discover available models for a configured provider

Global options:
  -h, --help                            Show help
  -v, --version                         Show version
`);
}

function askLine(prompt: string): Promise<string> {
  return new Promise((resolvePrompt) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, (ans) => {
      rl.close();
      resolvePrompt(ans.trim());
    });
  });
}

function askSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return askLine(prompt);
  }
  return new Promise((resolveSecret) => {
    writeOut(prompt);
    const stdin = process.stdin;
    const prevRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    let value = '';
    const onData = (buf: Buffer): void => {
      const ch = buf.toString('utf8');
      if (ch === '\r' || ch === '\n') {
        stdin.setRawMode(Boolean(prevRaw));
        stdin.pause();
        stdin.removeListener('data', onData);
        writeOut('\n');
        resolveSecret(value.trim());
      } else if (ch === '\u0003') {
        stdin.setRawMode(Boolean(prevRaw));
        process.exit(130);
      } else if (ch === '\u007f' || ch === '\b') {
        if (value.length > 0) value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function cmdInit(): Promise<void> {
  const current = loadConfigStrict();
  writeOut(`Skill Orchestrator v${VERSION} Setup\n`);
  writeOut('Default mode is "hint" (local BM25F, 0 network calls, <50ms p95).\n');
  const modeAns = (await askLine(`Mode [hint | hint+rerank | rewrite | off] (${current.mode}): `)) || current.mode;
  const normalized = normalizeModeInput(modeAns);
  if (!normalized) {
    throw new Error(`Invalid mode "${modeAns}"`);
  }

  let next = mergeConfig(current, {
    mode: normalized.mode,
    ...(normalized.rewritePolicy ? { rewritePolicy: normalized.rewritePolicy } : {}),
  });

  if (normalized.mode === 'hint+rerank' || normalized.mode === 'rewrite') {
    const key = await askSecret('API key (or ${ENV_VAR}, leave empty to keep local): ');
    if (key) {
      const baseAns = await askLine('Custom baseURL (leave empty for auto-detected provider): ');
      const kind: ProviderKind = detectProviderKind(key, baseAns || undefined);
      const provId = (await askLine(`Provider ID (${kind}): `)) || kind;
      const baseURL = isCanonicalLockedKind(kind)
        ? CANONICAL_PROVIDER_URLS[kind]
        : baseAns || defaultBaseUrlForKind(kind);

      const disc = await discoverModelsFromProvider(
        { id: provId, kind, name: provId, apiKey: key, baseURL, declaredModels: [] },
        { allowLoopback: kind === 'ollama', timeoutMs: 7000 },
      ).catch(() => ({ models: [] as readonly { readonly id: string }[] }));
      const defaultModel = disc.models[0]?.id || 'gpt-4o-mini';
      const modelId = (await askLine(`Model ID (${defaultModel}): `)) || defaultModel;

      next = mergeConfig(next, {
        activeProvider: provId,
        activeModel: modelId,
        providers: {
          ...next.providers,
          [provId]: {
            kind,
            name: provId,
            apiKey: key,
            ...(baseURL ? { baseURL } : {}),
            models: { [modelId]: { name: modelId } },
          },
        },
      });
    }
  }

  const saved = saveConfig(next);
  writeOut(`Saved v2 config to ${saved} (mode=${next.mode}, provider=${next.activeProvider}/${next.activeModel})\n`);
}

function cmdInstallOrUninstall(
  action: 'install' | 'uninstall',
  hostFlag: string | undefined,
  dryRun: boolean,
  workspaceDir: string | undefined,
): void {
  if (!hostFlag) {
    throw new Error(`Missing --host <id>. Available: ${listAdapters().map((a) => a.id).join(', ')}`);
  }
  const adapter = getAdapter(hostFlag);
  const ctx = buildAdapterContext({ workspaceDir });
  const result = action === 'install'
    ? adapter.install(ctx, { dryRun })
    : adapter.uninstall(ctx, { dryRun });

  const header = `${dryRun ? '[DRY-RUN] ' : ''}${action.toUpperCase()} ${adapter.displayName} (${adapter.id}, tier=${adapter.tier})`;
  writeOut(`${header}\n`);
  if (result.changes.length === 0) {
    writeOut('  No file changes required.\n');
  } else {
    for (const c of result.changes) {
      writeOut(`  - [${c.action}] ${c.path} — ${c.description}\n`);
    }
  }
  if (result.backups.length > 0) {
    writeOut(`  Backups created: ${result.backups.join(', ')}\n`);
  }
  for (const note of result.notes) {
    writeOut(`  Note: ${note}\n`);
  }
}

function cmdDoctor(workspaceDir: string | undefined, asJson: boolean): void {
  const cfgPath = getConfigPath();
  const checks: { readonly name: string; readonly status: 'ok' | 'warn' | 'fail'; readonly detail: string }[] = [];

  let config;
  try {
    config = loadConfigStrict();
    checks.push({
      name: 'config',
      status: 'ok',
      detail: `v${config.configVersion} mode=${config.mode} provider=${config.activeProvider}/${config.activeModel} (${cfgPath})`,
    });
  } catch (err) {
    checks.push({ name: 'config', status: 'fail', detail: err instanceof Error ? err.message : String(err) });
  }

  const wsPaths = workspaceDir ? [resolve(workspaceDir)] : [process.cwd()];
  const index = loadOrBuildSkillIndex({
    workspacePaths: wsPaths,
    trustedWorkspaces: config?.trustedWorkspaces ?? [],
  });
  checks.push({
    name: 'index',
    status: index.skills.length > 0 ? 'ok' : 'warn',
    detail: `skills=${index.skills.length} plugins=${index.plugins.length} subagents=${index.subagents.length} conflicts=${index.conflicts.length} hash=${index.registryHash}`,
  });

  if (index.untrustedWorkspacesSkipped.length > 0) {
    checks.push({
      name: 'workspace-trust',
      status: 'warn',
      detail: `Untrusted workspace skills skipped: ${index.untrustedWorkspacesSkipped.join(', ')} (run: skill-orchestrator trust <dir>)`,
    });
  } else {
    checks.push({
      name: 'workspace-trust',
      status: 'ok',
      detail: `trustedWorkspaces=${config?.trustedWorkspaces.length ?? 0}`,
    });
  }

  const ctx = buildAdapterContext({ workspaceDir });
  for (const adapter of listAdapters()) {
    const det = adapter.detect(ctx);
    if (det.detectedHost || det.installed) {
      checks.push(...adapter.doctor(ctx));
    }
  }

  if (asJson) {
    writeOut(`${JSON.stringify({ version: VERSION, checks }, null, 2)}\n`);
    return;
  }

  writeOut(`Skill Orchestrator v${VERSION} Doctor\n`);
  for (const ch of checks) {
    const icon = ch.status === 'ok' ? '[OK]  ' : ch.status === 'warn' ? '[WARN]' : '[FAIL]';
    writeOut(`  ${icon} ${ch.name}: ${ch.detail}\n`);
  }
}

function cmdStatus(asJson: boolean): void {
  const config = loadConfigStrict();
  const index = loadOrBuildSkillIndex({
    workspacePaths: [process.cwd()],
    trustedWorkspaces: config.trustedWorkspaces,
  });
  const ctx = buildAdapterContext({ workspaceDir: process.cwd() });
  const hosts = detectAllHosts(ctx);

  const payload = {
    version: VERSION,
    configPath: getConfigPath(),
    mode: config.mode,
    rewritePolicy: config.rewritePolicy,
    language: config.language,
    activeProvider: config.activeProvider,
    activeModel: config.activeModel,
    stopGate: config.stopGate,
    reactiveOnShellError: config.reactiveOnShellError,
    redactSecrets: config.redactSecrets,
    trustedWorkspaces: config.trustedWorkspaces,
    index: {
      skills: index.skills.length,
      plugins: index.plugins.length,
      subagents: index.subagents.length,
      conflicts: index.conflicts.length,
      untrustedWorkspacesSkipped: index.untrustedWorkspacesSkipped,
      registryHash: index.registryHash,
    },
    hosts: hosts.filter((h) => h.detectedHost || h.installed),
  };

  if (asJson) {
    writeOut(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  writeOut(`Skill Orchestrator v${VERSION}\n`);
  writeOut(`  Mode:      ${config.mode} (rewritePolicy=${config.rewritePolicy}, lang=${config.language})\n`);
  writeOut(`  Provider:  ${config.activeProvider} / ${config.activeModel}\n`);
  writeOut(`  Guards:    stopGate=${config.stopGate} reactiveOnShellError=${config.reactiveOnShellError} redactSecrets=${config.redactSecrets}\n`);
  writeOut(`  Index:     ${index.skills.length} skills, ${index.plugins.length} plugins, ${index.subagents.length} subagents (${index.conflicts.length} conflicts, hash=${index.registryHash})\n`);
  writeOut(`  Trusted:   ${config.trustedWorkspaces.length} workspace(s)\n`);
  for (const h of payload.hosts) {
    writeOut(`  Host:      ${h.host} (${h.tier}) — ${h.installed ? 'INSTALLED' : 'detected'}\n`);
  }
}

function cmdBench(skillCount: number, runs: number): void {
  const baseDir = join(tmpdir(), `so-bench-${process.pid}-${Date.now()}`);
  const skillsRoot = join(baseDir, 'skills');
  mkdirSync(skillsRoot, { recursive: true });
  const domains = ['react', 'postgres', 'security', 'docker', 'pytest', 'golang', 'rust', 'css', 'graphql', 'kubernetes'];

  for (let i = 0; i < skillCount; i += 1) {
    const dom = domains[i % domains.length]!;
    const dir = join(skillsRoot, `${dom}-skill-${i}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${dom}-skill-${i}\ndescription: Production guidance for ${dom} architecture, testing, debugging, and deployment variant ${i}.\nkeywords: [${dom}, variant-${i}, patterns]\n---\n\n# ${dom} skill ${i}\n`,
      'utf8',
    );
  }

  const index = buildSkillIndex({
    homeDir: baseDir,
    extraSkillDirs: [{ dir: skillsRoot, source: 'bench', host: 'bench', priority: 80 }],
  });

  const queries = [
    'Fix failing pytest unit test in django postgres migration',
    'Сделай редизайн интерфейса на react и tailwind',
    'Audit security vulnerabilities and SSRF in docker backend',
    'Optimize slow kubernetes deployment pipeline in golang',
  ];

  const times: number[] = [];
  for (let r = 0; r < runs; r += 1) {
    const q = queries[r % queries.length]!;
    const t0 = performance.now();
    matchCatalog(q, index, { topSkills: 5, workspacePaths: [baseDir] });
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const p50 = times[Math.floor(times.length * 0.5)] ?? 0;
  const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))] ?? 0;
  const avg = times.reduce((s, x) => s + x, 0) / Math.max(1, times.length);

  writeOut(
    `${JSON.stringify(
      {
        skills: index.skills.length,
        runs,
        p50Ms: Number(p50.toFixed(2)),
        p95Ms: Number(p95.toFixed(2)),
        avgMs: Number(avg.toFixed(2)),
      },
      null,
      2,
    )}\n`,
  );
}

async function cmdEval(filePath?: string): Promise<void> {
  const targetFile = filePath
    ? resolve(filePath)
    : join(buildAdapterContext().packageRoot, 'tests', 'fixtures', 'eval-queries.json');
  if (!existsSync(targetFile)) {
    throw new Error(`Eval fixture file not found: ${targetFile}`);
  }
  const fixture = JSON.parse(readFileSync(targetFile, 'utf8')) as {
    readonly catalog: readonly { readonly name: string; readonly description: string; readonly keywords?: readonly string[] }[];
    readonly queries: readonly {
      readonly prompt: string;
      readonly expectedAny: readonly string[];
      readonly forbidden?: readonly string[];
    }[];
  };

  const syntheticIndex = {
    version: 2 as const,
    builtAt: new Date().toISOString(),
    registryHash: 'eval',
    fingerprint: 'eval',
    workspaceKey: 'eval',
    untrustedWorkspacesSkipped: [],
    conflicts: [],
    skills: fixture.catalog.map((s) => ({
      id: `eval:${s.name}`,
      name: s.name,
      description: s.description,
      path: `/eval/${s.name}/SKILL.md`,
      source: 'eval',
      host: 'eval',
      priority: 80,
      manualOnly: false,
      untrustedWorkspace: false,
      keywords: s.keywords ?? [],
      tags: [],
      conflictWith: [],
      lifecycle: 'active' as const,
      contentHash: 'eval',
      byteSize: 400,
      tokenEstimate: 100,
      attachmentTriggers: [],
    })),
    plugins: [],
    subagents: [],
  };

  let hitAt3 = 0;
  let hitAt5 = 0;
  let trapViolations = 0;
  let nonEmptyQueries = 0;

  for (const q of fixture.queries) {
    const match = matchCatalog(q.prompt, syntheticIndex, { topSkills: 5 });
    const top3 = match.skills.slice(0, 3).map((m) => m.item.name);
    const top5 = match.skills.slice(0, 5).map((m) => m.item.name);

    if (q.expectedAny.length > 0) {
      nonEmptyQueries += 1;
      if (q.expectedAny.some((e) => top3.includes(e))) hitAt3 += 1;
      if (q.expectedAny.some((e) => top5.includes(e))) hitAt5 += 1;
    }
    if (q.forbidden && q.forbidden.some((f) => top3.includes(f))) {
      trapViolations += 1;
    }
  }

  const precisionAt3 = nonEmptyQueries > 0 ? hitAt3 / nonEmptyQueries : 0;
  const recallAt5 = nonEmptyQueries > 0 ? hitAt5 / nonEmptyQueries : 0;
  writeOut(
    `${JSON.stringify(
      {
        totalQueries: fixture.queries.length,
        evaluatedQueries: nonEmptyQueries,
        precisionAt3: Number(precisionAt3.toFixed(4)),
        recallAt5: Number(recallAt5.toFixed(4)),
        trapViolations,
      },
      null,
      2,
    )}\n`,
  );
}

async function cmdUi(options: {
  readonly port: number;
  readonly host: string;
  readonly allowRemoteHttp: boolean;
  readonly open: boolean;
}): Promise<void> {
  if (!isLoopbackHost(options.host) && !options.allowRemoteHttp) {
    throw new Error(
      `Refusing to bind Web UI to non-loopback host "${options.host}" without --allow-remote-http.\n` +
        'Recommended for remote servers: keep --host 127.0.0.1 and use SSH port forwarding:\n' +
        `  ssh -L ${options.port}:127.0.0.1:${options.port} <user>@<server>\n`,
    );
  }

  const config = loadConfigStrict();
  const running = await startUiServer({
    host: options.host,
    port: options.port,
    idleTimeoutMinutes: config.uiIdleTimeoutMinutes,
  });

  writeUiDaemonRecord({
    pid: process.pid,
    host: running.host,
    port: running.port,
    instanceId: running.instanceId,
    startedAt: new Date().toISOString(),
  });

  const loginUrl = running.getLoginUrl();
  writeOut(`Skill Orchestrator v${VERSION} Web UI running on http://${running.host}:${running.port}\n`);
  writeOut(`One-time login URL (valid 5 min, single use):\n  ${loginUrl}\n`);

  if (detectSshSession()) {
    writeOut(
      `\nSSH session detected. Forward the port locally:\n  ssh -L ${running.port}:127.0.0.1:${running.port} <user>@<server>\n`,
    );
  }
  if (!isLoopbackHost(running.host)) {
    writeErr('WARNING: Plain HTTP bound to non-loopback interface. Put behind HTTPS reverse proxy or SSH tunnel.\n');
  }
  writeOut(`Auto-shutdown after ${config.uiIdleTimeoutMinutes} minutes of inactivity. Press Ctrl+C to stop.\n`);

  if (options.open && !detectSshSession()) {
    openBrowserBestEffort(loginUrl);
  }

  const shutdown = (): void => {
    clearUiDaemonRecord();
    void running.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    strict: false,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      host: { type: 'string' },
      workspace: { type: 'string' },
      cwd: { type: 'string' },
      'dry-run': { type: 'boolean' },
      json: { type: 'boolean' },
      force: { type: 'boolean' },
      'show-conflicts': { type: 'boolean' },
      'no-llm': { type: 'boolean' },
      limit: { type: 'string' },
      policy: { type: 'string' },
      file: { type: 'string' },
      skills: { type: 'string' },
      runs: { type: 'string' },
      port: { type: 'string' },
      'allow-remote-http': { type: 'boolean' },
      open: { type: 'boolean' },
      provider: { type: 'string' },
      'key-stdin': { type: 'boolean' },
    },
  });

  if (values.version) {
    writeOut(`${VERSION}\n`);
    return;
  }

  const cmd = positionals[0];
  if (!cmd || values.help) {
    printHelp();
    return;
  }

  switch (cmd) {
    case 'init':
      await cmdInit();
      return;

    case 'install':
      cmdInstallOrUninstall(
        'install',
        typeof values.host === 'string' ? values.host : positionals[1],
        Boolean(values['dry-run']),
        typeof values.workspace === 'string' ? values.workspace : undefined,
      );
      return;

    case 'uninstall':
      cmdInstallOrUninstall(
        'uninstall',
        typeof values.host === 'string' ? values.host : positionals[1],
        Boolean(values['dry-run']),
        typeof values.workspace === 'string' ? values.workspace : undefined,
      );
      return;

    case 'doctor':
      cmdDoctor(typeof values.workspace === 'string' ? values.workspace : undefined, Boolean(values.json));
      return;

    case 'status':
      cmdStatus(Boolean(values.json));
      return;

    case 'mode': {
      const target = positionals[1];
      if (!target) throw new Error('Usage: skill-orchestrator mode <hint|hint+rerank|rewrite|off>');
      const mapped = normalizeModeInput(target);
      if (!mapped) throw new Error(`Invalid mode "${target}". Use: hint | hint+rerank | rewrite | off`);
      const current = loadConfigStrict();
      const policyVal = typeof values.policy === 'string' ? values.policy : mapped.rewritePolicy;
      const next = mergeConfig(current, {
        mode: mapped.mode,
        ...(policyVal === 'smart' || policyVal === 'full' || policyVal === 'confirm'
          ? { rewritePolicy: policyVal }
          : {}),
      });
      saveConfig(next);
      writeOut(`Mode set to ${next.mode} (rewritePolicy=${next.rewritePolicy})\n`);
      return;
    }

    case 'trust': {
      const targetDir = positionals[1] || process.cwd();
      const res = trustWorkspace(targetDir);
      writeOut(`Trusted workspace: ${res.canonicalPath}\n`);
      return;
    }

    case 'untrust': {
      const targetDir = positionals[1] || process.cwd();
      const res = untrustWorkspace(targetDir);
      writeOut(`Untrusted workspace: ${res.canonicalPath}\n`);
      return;
    }

    case 'index': {
      const cfg = loadConfigStrict();
      const idx = loadOrBuildSkillIndex({
        workspacePaths: [process.cwd()],
        trustedWorkspaces: cfg.trustedWorkspaces,
        forceRebuild: Boolean(values.force),
      });
      writeOut(
        `Indexed ${idx.skills.length} skills, ${idx.plugins.length} plugins, ${idx.subagents.length} subagents (hash=${idx.registryHash}, conflicts=${idx.conflicts.length})\n`,
      );
      if (values['show-conflicts'] && idx.conflicts.length > 0) {
        for (const c of idx.conflicts) {
          writeOut(`  CONFLICT ${c.name}: ${c.sources.map((s) => `${s.source} (${s.path})`).join(' | ')}\n`);
        }
      }
      return;
    }

    case 'changes': {
      const cfg = loadConfigStrict();
      const opts = { workspacePaths: [process.cwd()], trustedWorkspaces: cfg.trustedWorkspaces };
      const cachePath = getWorkspaceIndexCachePath(opts);
      const prev = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : null;
      const next = buildSkillIndex(opts);
      const diff = detectSkillChanges(prev, next);
      writeOut(`${JSON.stringify(diff, null, 2)}\n`);
      return;
    }

    case 'check': {
      const cfg = loadConfigStrict();
      const idx = loadOrBuildSkillIndex({
        workspacePaths: [process.cwd()],
        trustedWorkspaces: cfg.trustedWorkspaces,
      });
      const issues = lintSkills(idx);
      if (values.json) {
        writeOut(`${JSON.stringify({ totalSkills: idx.skills.length, issues }, null, 2)}\n`);
      } else if (issues.length === 0) {
        writeOut(`All ${idx.skills.length} indexed skills passed checks.\n`);
      } else {
        for (const iss of issues) {
          writeOut(`[${iss.severity.toUpperCase()}] ${iss.skillId}: ${iss.message}\n`);
        }
      }
      return;
    }

    case 'search': {
      const query = positionals.slice(1).join(' ').trim();
      if (!query) throw new Error('Usage: skill-orchestrator search <query>');
      const cfg = loadConfigStrict();
      const idx = loadOrBuildSkillIndex({ workspacePaths: [process.cwd()], trustedWorkspaces: cfg.trustedWorkspaces });
      const limit = Number(values.limit) || 5;
      const res = matchCatalog(query, idx, { topSkills: limit, workspacePaths: [process.cwd()], config: cfg });
      for (const m of res.skills) {
        writeOut(`${m.score.toFixed(2).padStart(6)}  ${m.item.name} [${m.item.source}] — ${m.reasons.join(', ')}\n`);
      }
      if (res.manualCommandHints.length > 0) {
        writeOut(`Manual-only commands: ${res.manualCommandHints.map((s) => `/${s.name}`).join(', ')}\n`);
      }
      return;
    }

    case 'test-prompt': {
      const prompt = positionals.slice(1).join(' ').trim();
      if (!prompt) throw new Error('Usage: skill-orchestrator test-prompt "<prompt>" [--no-llm]');
      const cfg = loadConfigStrict();
      const ws = typeof values.cwd === 'string' ? resolve(values.cwd) : process.cwd();
      const idx = loadOrBuildSkillIndex({ workspacePaths: [ws], trustedWorkspaces: cfg.trustedWorkspaces });
      const result = await orchestratePrompt(prompt, cfg, idx, {
        workspacePaths: [ws],
        disableLlm: Boolean(values['no-llm']),
      });
      writeOut(`${JSON.stringify(result, null, 2)}\n`);
      return;
    }

    case 'mcp-test': {
      const toolName = positionals[1];
      if (!toolName) throw new Error('Usage: skill-orchestrator mcp-test <tool> [json-args]');
      const rawArgs = positionals[2] ? (JSON.parse(positionals[2]) as Record<string, unknown>) : {};
      const resp = handleMcpRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: toolName, arguments: rawArgs },
      });
      writeOut(`${JSON.stringify(resp, null, 2)}\n`);
      return;
    }

    case 'eval':
      await cmdEval(typeof values.file === 'string' ? values.file : undefined);
      return;

    case 'bench':
      cmdBench(Number(values.skills) || 500, Number(values.runs) || 40);
      return;

    case 'logs': {
      const limit = Number(values.limit) || 40;
      const entries = readRecentDiagLogs(limit);
      writeOut(`${JSON.stringify(entries, null, 2)}\n`);
      return;
    }

    case 'ui':
      await cmdUi({
        port: Number(values.port) || 4789,
        host: typeof values.host === 'string' ? values.host : '127.0.0.1',
        allowRemoteHttp: Boolean(values['allow-remote-http']),
        open: Boolean(values.open),
      });
      return;

    case 'ui-url': {
      const active = await isVerifiedDaemonRunning();
      if (!active) {
        writeOut('Web UI is not running (on-demand in v2). Start it with:\n  skill-orchestrator ui\n');
        return;
      }
      writeOut(`Web UI daemon is active (PID ${active.pid}) at http://${active.host}:${active.port}\n`);
      writeOut('Note: for security, one-time login tickets are issued only when starting `skill-orchestrator ui`.\n');
      return;
    }

    case 'models': {
      const cfg = loadConfigStrict();
      const provId = typeof values.provider === 'string' ? values.provider : cfg.activeProvider;
      const resolved = resolveProvider(cfg, provId);
      let apiKey = resolved.apiKey;
      if (values['key-stdin']) {
        apiKey = (await readStdin()).trim();
      }
      const disc = await discoverModelsFromProvider(
        { ...resolved, apiKey },
        { allowLoopback: resolved.kind === 'ollama', timeoutMs: 8000 },
      );
      for (const m of disc.models) {
        writeOut(`${m.id}${m.recommended ? ' [fast]' : ''} (${m.source})\n`);
      }
      return;
    }

    default:
      writeErr(`Unknown command: "${cmd}"\nRun "skill-orchestrator --help" for usage.\n`);
      process.exitCode = 1;
  }
}

main().catch((err) => {
  writeErr(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
