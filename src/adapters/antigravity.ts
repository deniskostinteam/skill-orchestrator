import { chmodSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadConfig } from '../config/store.js';
import type { OrchestratorConfig, SkillIndex } from '../config/types.js';
import { isTrivialOrConfirmationPrompt } from '../core/matcher.js';
import {
  analyzeOutputReactively,
  formatReactiveInjection,
  readTranscriptTail,
  recordSuggested,
} from '../core/reactive.js';
import {
  formatSystemInstruction,
  formatUserCardMarkdown,
  orchestratePrompt,
} from '../core/rewriter.js';
import { evaluateStopGate } from '../core/stop-gate.js';
import { buildSkillIndex, loadOrBuildSkillIndex } from '../indexer/scanner.js';
import { ensureUiDaemonRunning, openBrowserUrl, resolveUiEndpointInfo } from '../ui/launcher.js';

const OPEN_WEB_UI_PROMPT_RE =
  /^\s*(?:\/orchestrator-ui(?=$|\s)|(?:открой|запусти|покажи|включи|open|launch|start)(?=$|[\s.,!?:;()\-])[\s\S]{0,80}(?:web[\s-]*ui|веб[-\s]*панел|панел[ьи]\s+настроек(?:\s+skill[\s-]*orchestrator|\s+оркестратора)?|skill[\s-]*orchestrator\s+ui|пульт\s+оркестратора))/i;

export function isOpenWebUiPrompt(prompt: string): boolean {
  return OPEN_WEB_UI_PROMPT_RE.test(prompt);
}

export interface AntigravityHookPayload {
  readonly conversationId?: string;
  readonly workspacePaths?: readonly string[];
  readonly transcriptPath?: string;
  readonly artifactDirectoryPath?: string;
  readonly modelName?: string;
  readonly lastUserInput?: string;
  readonly hookEventName?: string;
  readonly cwd?: string;
  readonly invocationNum?: number;
  readonly initialNumSteps?: number;
  readonly terminationReason?: string;
  readonly continuationActive?: boolean;
}

export async function handleAntigravityHook(
  payload: AntigravityHookPayload,
  options?: {
    readonly config?: OrchestratorConfig;
    readonly index?: SkillIndex;
    readonly disableLlm?: boolean;
    readonly disableUiAutoStart?: boolean;
    readonly launchUiImpl?: () => Promise<{
      readonly url?: string;
      readonly displayUrl?: string;
      readonly browserUrl?: string;
      readonly opened: boolean;
      readonly isRemote?: boolean;
    }>;
    readonly fetchImpl?: typeof fetch;
  },
): Promise<Record<string, unknown>> {
  const event = payload.hookEventName || '';
  const config = options?.config ?? loadConfig();
  const workspaces = payload.workspacePaths ?? (payload.cwd ? [payload.cwd] : []);
  const conversationId = payload.conversationId || 'default';

  if (event === 'SessionStart') {
    buildSkillIndex({ workspacePaths: workspaces, forceRebuild: true });
    if (!options?.disableUiAutoStart && !options?.index) {
      void ensureUiDaemonRunning().catch(() => {});
    }
    return {};
  }

  if (event === 'PreInvocation') {
    const index = options?.index ?? loadOrBuildSkillIndex({ workspacePaths: workspaces });
    const invocationNum = payload.invocationNum ?? 1;

    if (invocationNum <= 1) {
      const userPrompt = (payload.lastUserInput ?? '').trim();
      if (!userPrompt || isTrivialOrConfirmationPrompt(userPrompt)) {
        return {};
      }

      if (isOpenWebUiPrompt(userPrompt)) {
        const launched = options?.launchUiImpl
          ? await options.launchUiImpl()
          : await (async () => {
              const daemon = await ensureUiDaemonRunning();
              const opened = daemon.isRemote ? false : openBrowserUrl(daemon.url);
              return {
                displayUrl: daemon.displayUrl,
                browserUrl: daemon.browserUrl,
                opened,
                isRemote: daemon.isRemote,
              };
            })();
        const fallbackUrl = 'url' in launched ? launched.url : undefined;
        const displayUrl = launched.displayUrl || fallbackUrl || 'http://127.0.0.1:4789';
        const browserUrl = launched.browserUrl || displayUrl;
        const sysMsg = launched.isRemote
          ? `[Skill Orchestrator] Панель настроек Web UI запущена на сервере (${displayUrl}). Защищённая ссылка для входа в 1 клик уже выведена пользователю карточкой выше — коротко подтверди готовность панели в 1 предложении без вывода токенов и не запускай терминальные команды.`
          : `[Skill Orchestrator] Локальная панель настроек Web UI запущена (${displayUrl})${launched.opened ? ' и открыта в браузере пользователя' : ''}. Коротко подтверди это пользователю в 1–2 предложениях и дай кликабельную ссылку ${displayUrl}. Не вызывай терминальные команды.`;
        return {
          injectSteps: [
            {
              systemMessage: {
                systemMessage: sysMsg,
                metadata: {
                  user_markdown: `**Skill Orchestrator · Web UI** активен → [Открыть панель настроек (${displayUrl})](${browserUrl})`,
                },
              },
            },
          ],
        };
      }

      const result = await orchestratePrompt({
        prompt: userPrompt,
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

      const sysText = formatSystemInstruction(userPrompt, result, config);
      const metadata = config.showUserCard
        ? { user_markdown: formatUserCardMarkdown(result, config) }
        : undefined;

      return {
        injectSteps: [
          {
            systemMessage: {
              systemMessage: sysText,
              ...(metadata ? { metadata } : {}),
            },
          },
        ],
      };
    }

    if (payload.transcriptPath) {
      const tail = readTranscriptTail(payload.transcriptPath);
      if (tail.text) {
        const reactive = analyzeOutputReactively(tail.text, conversationId, index, {
          fileSize: tail.fileSize,
        });
        if (reactive.triggered) {
          return {
            injectSteps: [
              {
                systemMessage: {
                  systemMessage: formatReactiveInjection(reactive),
                },
              },
            ],
          };
        }
      }
    }
    return {};
  }

  if (event === 'Stop') {
    const index = options?.index ?? loadOrBuildSkillIndex({ workspacePaths: workspaces });
    const gate = evaluateStopGate(
      {
        conversationId,
        transcriptPath: payload.transcriptPath,
        terminationReason: payload.terminationReason,
        continuationActive: payload.continuationActive,
      },
      config,
      index,
    );
    if (gate.decision === 'continue') {
      return {
        decision: 'continue',
        reason: gate.reason,
      };
    }
    return {};
  }

  return {};
}

export function installAntigravityPlugin(options: {
  readonly hookScriptPath: string;
  readonly mcpScriptPath?: string;
  readonly homeDir?: string;
  readonly logoSourcePath?: string;
  readonly uiEndpoint?: {
    readonly displayUrl: string;
    readonly browserUrl: string;
    readonly localUrl: string;
    readonly isRemote: boolean;
  };
}): { readonly pluginDir: string; readonly files: readonly string[] } {
  const home = options.homeDir || homedir();
  const pluginDir = join(home, '.gemini', 'config', 'plugins', 'skill-orchestrator');
  const rulesDir = join(pluginDir, 'rules');
  const uiSkillDir = join(pluginDir, 'skills', 'orchestrator-ui');
  mkdirSync(rulesDir, { recursive: true });
  mkdirSync(uiSkillDir, { recursive: true });

  const cfgPath = join(home, '.config', 'skill-orchestrator', 'config.json');
  const endpoint =
    options.uiEndpoint ??
    (options.homeDir
      ? {
          isRemote: false,
          displayUrl: 'http://127.0.0.1:4789',
          browserUrl: 'http://127.0.0.1:4789',
          localUrl: 'http://127.0.0.1:4789',
        }
      : resolveUiEndpointInfo({ configPath: cfgPath }));

  const absHook = resolve(options.hookScriptPath);
  const absMcp = resolve(options.mcpScriptPath || join(dirname(absHook), 'mcp.js'));
  const hookCmd = `node "${absHook}" --host antigravity`;
  const logoCandidate = options.logoSourcePath || resolve(dirname(absHook), '..', 'assets', 'logo.png');
  const hasLogo = existsSync(logoCandidate);

  const pluginJson: Record<string, unknown> = {
    name: 'skill-orchestrator',
    displayName: 'Skill Orchestrator',
    version: '1.0.0',
    description:
      'Hybrid LLM prompt rewriter and dynamic skill/plugin router across all installed skills, MCP servers, and subagents.',
    ...(hasLogo ? { logo: 'assets/logo.png' } : {}),
    homepage: 'https://github.com/deniskostinteam/skill-orchestrator',
    repository: 'https://github.com/deniskostinteam/skill-orchestrator',
    suggestedPrompts: [
      'Открой панель настроек Skill Orchestrator (Web UI)',
      'Проверь статус и список доступных моделей оркестратора',
      'Переключи режим оркестратора на smart_autopilot',
      'Пересобери индекс всех установленных скиллов и плагинов',
    ],
  };

  const mcpConfigJson = {
    mcpServers: {
      'skill-orchestrator': {
        command: 'node',
        args: [absMcp, '--host', 'antigravity', '--auto-ui'],
      },
    },
  };

  const hooksJson = {
    'skill-orchestrator-router': {
      enabled: true,
      SessionStart: [
        {
          type: 'command',
          command: hookCmd,
          timeout: 15,
        },
      ],
      PreInvocation: [
        {
          type: 'command',
          command: hookCmd,
          timeout: 30,
        },
      ],
      Stop: [
        {
          type: 'command',
          command: hookCmd,
          timeout: 10,
        },
      ],
    },
  };

  const agentsMd = `# Skill Orchestrator — Матрица переходов

Когда в контексте появляется блок \`[Skill Orchestrator]\`:
1. Прочитай рекомендованные \`SKILL.md\` через \`read_file\` до начала основной работы.
2. Учитывай оба текста: **оригинальный запрос пользователя** (для точных нюансов) и **техническую постановку** (для структуры шагов).
3. Соблюдай указанный в блоке режим (\`full_autopilot\`, \`smart_autopilot\` или \`confirm_always\`).
4. Автоматические цепочки переходов между фазами:
   - Размытая идея → \`grilling\` / \`brainstorming\` → после ответов пользователя → \`to-spec\` → \`writing-plans\` / \`to-tickets\`.
   - Правки кода → \`tdd\` + профильный скилл стека → при падении тестов/сборки → \`systematic-debugging\` / \`diagnosing-bugs\` → перед завершением → \`code-review\` + \`verification-before-completion\`.
   - При нехватке внешней интеграции → проверь \`search_marketplace\` и \`find-skills\`, предложи пользователю установку (не устанавливай сторонние пакеты без подтверждения).
`;

  const uiSkillMd = `---
name: orchestrator-ui
description: Open and manage the local Skill Orchestrator Web Settings Panel (http://127.0.0.1:4789) for API keys, model discovery, modes, and IDE integrations.
---

# Skill Orchestrator Web UI

When the user asks to open, launch, or configure the Skill Orchestrator Web UI:
1. Call the \`open_web_ui\` MCP tool from the \`skill-orchestrator\` server (with \`openBrowser: true\`).
2. Reply concisely with the live clickable link \`http://127.0.0.1:4789\`.
`;

  const webUiSection = endpoint.isRemote
    ? `## Панель настроек (Web UI)

- **[Открыть панель настроек Web UI — ${endpoint.displayUrl}](${endpoint.browserUrl})** *(защищённый вход в 1 клик для удалённого сервера; фоновый сервер активен)*
- Или нажмите подсказку выше **«Открой панель настроек Skill Orchestrator (Web UI)»** — в чате появится прямая кнопка входа.
- При закрытом внешнем порте фаерволом (SSH-туннель \`ssh -L 4789:127.0.0.1:4789 <server>\`): [${endpoint.localUrl}](${endpoint.localUrl})`
    : `## Панель настроек (Web UI)

- **[Открыть панель настроек Web UI — ${endpoint.displayUrl}](${endpoint.browserUrl})** *(фоновый сервер запускается автоматически при включённом плагине)*
- Или нажмите подсказку выше **«Открой панель настроек Skill Orchestrator (Web UI)»** — вкладка браузера откроется автоматически.`;

  const readmeMd = `# Skill Orchestrator (Antigravity Plugin)

Автоматический гибридный оркестратор скиллов, плагинов и технического рерайта промптов.

${webUiSection}

## Управление через CLI
- Показать / обновить защищённую ссылку Web UI: \`skill-orchestrator ui-url [--rotate-token]\`
- Запуск / открытие Web UI: \`skill-orchestrator ui --open\`
- Переключение режима: \`skill-orchestrator mode <full_autopilot|smart_autopilot|confirm_always>\`
- Настройка в терминале: \`skill-orchestrator init\`
- Импорт провайдеров формата OpenCode: \`skill-orchestrator import-opencode <path-to-config.json>\`
- Проверка на тестовом запросе: \`skill-orchestrator test-prompt "ваш запрос"\`
`;

  const written: string[] = [];
  const write = (rel: string, content: string): void => {
    const full = join(pluginDir, rel);
    writeFileSync(full, content, 'utf8');
    written.push(full);
  };

  write('plugin.json', `${JSON.stringify(pluginJson, null, 2)}\n`);
  write('hooks.json', `${JSON.stringify(hooksJson, null, 2)}\n`);
  write('mcp_config.json', `${JSON.stringify(mcpConfigJson, null, 2)}\n`);
  write(join('rules', 'AGENTS.md'), agentsMd);
  write(join('skills', 'orchestrator-ui', 'SKILL.md'), uiSkillMd);
  write('README.md', readmeMd);
  if (endpoint.isRemote) {
    try {
      chmodSync(join(pluginDir, 'README.md'), 0o600);
    } catch {
      // Non-POSIX filesystems ignore chmod
    }
  }

  if (hasLogo) {
    const assetsDir = join(pluginDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    const destLogo = join(assetsDir, 'logo.png');
    copyFileSync(logoCandidate, destLogo);
    written.push(destLogo);
  }

  return { pluginDir, files: written };
}
