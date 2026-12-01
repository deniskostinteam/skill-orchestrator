import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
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
    readonly fetchImpl?: typeof fetch;
  },
): Promise<Record<string, unknown>> {
  const event = payload.hookEventName || '';
  const config = options?.config ?? loadConfig();
  const workspaces = payload.workspacePaths ?? (payload.cwd ? [payload.cwd] : []);
  const conversationId = payload.conversationId || 'default';

  if (event === 'SessionStart') {
    buildSkillIndex({ workspacePaths: workspaces, forceRebuild: true });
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
  readonly homeDir?: string;
  readonly logoSourcePath?: string;
}): { readonly pluginDir: string; readonly files: readonly string[] } {
  const home = options.homeDir || homedir();
  const pluginDir = join(home, '.gemini', 'config', 'plugins', 'skill-orchestrator');
  const rulesDir = join(pluginDir, 'rules');
  mkdirSync(rulesDir, { recursive: true });

  const absHook = resolve(options.hookScriptPath);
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
      'Проверь статус и список доступных моделей оркестратора',
      'Переключи режим оркестратора на smart_autopilot',
      'Пересобери индекс всех установленных скиллов и плагинов',
    ],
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

  const readmeMd = `# Skill Orchestrator (Antigravity Plugin)

Автоматический гибридный оркестратор скиллов, плагинов и технического рерайта промптов.

## Управление
- Переключение режима: \`skill-orchestrator mode <full_autopilot|smart_autopilot|confirm_always>\`
- Настройка API-ключа и автопоиск моделей: \`skill-orchestrator init\`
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
  write(join('rules', 'AGENTS.md'), agentsMd);
  write('README.md', readmeMd);

  if (hasLogo) {
    const assetsDir = join(pluginDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    const destLogo = join(assetsDir, 'logo.png');
    copyFileSync(logoCandidate, destLogo);
    written.push(destLogo);
  }

  return { pluginDir, files: written };
}
