import { resolveProvider } from '../config/store.js';
import type {
  OrchestratorConfig,
  RewriteResult,
  SkillIndex,
} from '../config/types.js';
import { callLlmJson } from '../providers/llm-client.js';
import { matchCandidates, type MatchCandidatesResult } from './matcher.js';

interface LlmRewritePayload {
  readonly rewrittenPrompt?: string;
  readonly intentCategory?: string;
  readonly needsClarification?: boolean;
  readonly clarifyingQuestions?: readonly string[];
  readonly selectedSkills?: readonly { readonly name?: string; readonly reason?: string }[];
  readonly selectedPluginsMcp?: readonly { readonly name?: string; readonly reason?: string }[];
  readonly selectedSubagents?: readonly { readonly name?: string; readonly reason?: string }[];
  readonly missingCapabilityQuery?: string | null;
}

const SYSTEM_PROMPT = `You are Skill Orchestrator, a concise technical prompt rewriter and skill/plugin router for AI coding agents.
Given a raw user message, optional attachment hints, and a shortlist of candidate local skills/plugins/subagents:
1. Rewrite the user's message into a clear, actionable technical specification IN THE SAME LANGUAGE AS THE USER (Russian if user wrote Russian, English if English).
   - Structure briefly: Цель (Goal), Контекст/Входные данные (Context), Технические требования (Requirements), Критерии готовности (Acceptance Criteria).
   - STRICT ANTI-HALLUCINATION RULE: NEVER invent libraries, frameworks, file paths, or business requirements the user did not mention. If key details are missing, list them in "clarifyingQuestions" instead of guessing.
2. Select ONLY the most relevant skills (0 to 4) from the provided candidates. Do not invent skill names not in the candidate list.
3. Select relevant plugins/MCP servers (0 to 2) and subagents (0 to 2) from the candidate list if genuinely helpful.
4. Set "needsClarification": true ONLY when the prompt is genuinely ambiguous or huge and proceeding blindly would likely build the wrong thing.
5. Set "missingCapabilityQuery" to a short search phrase ONLY if the user needs an external integration/product (like Notion, Figma, Jira, Stripe) that is clearly absent from the installed candidates; otherwise null.

Return ONLY valid JSON matching this schema:
{
  "rewrittenPrompt": "string",
  "intentCategory": "feature|bugfix|design|architecture|docs|data|research|ops|general",
  "needsClarification": boolean,
  "clarifyingQuestions": ["string"],
  "selectedSkills": [{"name": "exact-skill-name", "reason": "short reason"}],
  "selectedPluginsMcp": [{"name": "exact-plugin-or-mcp-name", "reason": "short reason"}],
  "selectedSubagents": [{"name": "exact-subagent-name", "reason": "short reason"}],
  "missingCapabilityQuery": "string or null"
}`;

export interface OrchestrateOptions {
  readonly prompt: string;
  readonly attachments?: readonly string[];
  readonly workspacePaths?: readonly string[];
  readonly config: OrchestratorConfig;
  readonly index: SkillIndex;
  readonly disableLlm?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export async function orchestratePrompt(options: OrchestrateOptions): Promise<RewriteResult> {
  const started = Date.now();
  const candidates = matchCandidates(options.prompt, options.index, {
    attachments: options.attachments,
    maxSkills: 15,
    maxPlugins: 5,
    maxSubagents: 5,
  });

  const provider = resolveProvider(options.config);
  const model = options.config.activeModel || (provider.kind === 'agy' ? 'gemini-4-hydrogen-low' : '');

  const skillMap = new Map(options.index.skills.map((s) => [s.name, s]));

  if (!options.disableLlm) {
    try {
      const userPayload = buildLlmUserPayload(options.prompt, options.attachments ?? [], options.workspacePaths ?? [], candidates);
      const llmResp = await callLlmJson<LlmRewritePayload>({
        provider,
        model,
        systemPrompt: SYSTEM_PROMPT,
        userPrompt: userPayload,
        timeoutMs: options.config.timeoutMs,
        fetchImpl: options.fetchImpl,
      });

      const validSkills = (llmResp.selectedSkills ?? [])
        .map((s) => {
          const found = s.name ? skillMap.get(s.name) : undefined;
          if (!found) return null;
          return {
            name: found.name,
            path: found.path,
            reason: s.reason || found.description.slice(0, 90),
          };
        })
        .filter((x): x is { name: string; path: string; reason: string } => x !== null)
        .slice(0, 4);

      const finalSkills = validSkills.length > 0 ? validSkills : fallbackTopSkills(candidates);

      return {
        rewrittenPrompt: llmResp.rewrittenPrompt?.trim() || buildLocalStructuredPrompt(options.prompt, candidates),
        intentCategory: llmResp.intentCategory || 'general',
        needsClarification: Boolean(llmResp.needsClarification),
        clarifyingQuestions: Array.isArray(llmResp.clarifyingQuestions)
          ? llmResp.clarifyingQuestions.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 4)
          : [],
        selectedSkills: finalSkills,
        selectedPluginsMcp: (llmResp.selectedPluginsMcp ?? [])
          .filter((p): p is { name: string; reason: string } => Boolean(p.name))
          .map((p) => ({ name: p.name!, reason: p.reason || 'Relevant integration' }))
          .slice(0, 3),
        selectedSubagents: (llmResp.selectedSubagents ?? [])
          .filter((a): a is { name: string; reason: string } => Boolean(a.name))
          .map((a) => ({ name: a.name!, reason: a.reason || 'Specialized subagent' }))
          .slice(0, 2),
        missingCapabilityQuery:
          typeof llmResp.missingCapabilityQuery === 'string' && llmResp.missingCapabilityQuery.trim().length > 0
            ? llmResp.missingCapabilityQuery.trim()
            : null,
        usedLlm: true,
        providerUsed: provider.id,
        modelUsed: model,
        latencyMs: Date.now() - started,
      };
    } catch {
      // Fall back seamlessly to local BM25 orchestrator so chat never stalls
    }
  }

  return buildFallbackResult(options.prompt, candidates, started);
}

function buildLlmUserPayload(
  rawPrompt: string,
  attachments: readonly string[],
  workspacePaths: readonly string[],
  candidates: MatchCandidatesResult,
): string {
  const skillsText = candidates.skills
    .map((m) => `- ${m.item.name} [${m.item.source}${m.item.manualOnly ? ', manual' : ''}]: ${m.item.description.slice(0, 180)}`)
    .join('\n');

  const pluginsText = candidates.plugins
    .map((m) => `- ${m.item.name} (MCP: ${m.item.mcpServers.join(', ') || 'none'}): ${m.item.description.slice(0, 140)}`)
    .join('\n');

  const agentsText = candidates.subagents
    .map((m) => `- ${m.item.name}: ${m.item.description.slice(0, 140)}`)
    .join('\n');

  return [
    `USER PROMPT:\n${rawPrompt}`,
    attachments.length > 0 ? `\nATTACHMENTS:\n${attachments.join(', ')}` : '',
    candidates.detectedAttachmentKinds.length > 0
      ? `\nDETECTED MODALITIES: ${candidates.detectedAttachmentKinds.join(', ')}`
      : '',
    workspacePaths.length > 0 ? `\nWORKSPACES: ${workspacePaths.join(', ')}` : '',
    `\nCANDIDATE SKILLS (${candidates.skills.length}):\n${skillsText || '(none matched)'}`,
    pluginsText ? `\nCANDIDATE PLUGINS / MCP:\n${pluginsText}` : '',
    agentsText ? `\nCANDIDATE SUBAGENTS:\n${agentsText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function fallbackTopSkills(candidates: MatchCandidatesResult): readonly {
  readonly name: string;
  readonly path: string;
  readonly reason: string;
}[] {
  return candidates.skills
    .filter((m) => m.score >= 4)
    .slice(0, 4)
    .map((m) => ({
      name: m.item.name,
      path: m.item.path,
      reason: m.reasons.join(', ') || `local score ${m.score}`,
    }));
}

function buildLocalStructuredPrompt(rawPrompt: string, candidates: MatchCandidatesResult): string {
  const modalities =
    candidates.detectedAttachmentKinds.length > 0
      ? `\n- Обнаруженные типы файлов/модальности: ${candidates.detectedAttachmentKinds.join(', ')}`
      : '';
  return `Цель: выполнить запрос пользователя точно по указанному объёму без додумывания лишних требований.\n- Постановка: ${rawPrompt.trim()}${modalities}\n- Проверка: подтвердить результат реальными командами/выводом перед завершением.`;
}

function buildFallbackResult(
  rawPrompt: string,
  candidates: MatchCandidatesResult,
  started: number,
): RewriteResult {
  const topSkills = fallbackTopSkills(candidates);
  const topPlugins = candidates.plugins.slice(0, 2).map((m) => {
    const firstMcp = m.item.mcpServers[0];
    const displayName = firstMcp && firstMcp !== 'mcp' ? firstMcp : m.item.name;
    return {
      name: displayName,
      reason: m.reasons.join(', ') || m.item.description.slice(0, 80),
    };
  });
  const topAgents = candidates.subagents.slice(0, 2).map((m) => ({
    name: m.item.name,
    reason: m.item.description.slice(0, 80),
  }));

  return {
    rewrittenPrompt: buildLocalStructuredPrompt(rawPrompt, candidates),
    intentCategory: 'general',
    needsClarification: false,
    clarifyingQuestions: [],
    selectedSkills: topSkills,
    selectedPluginsMcp: topPlugins,
    selectedSubagents: topAgents,
    missingCapabilityQuery: null,
    usedLlm: false,
    providerUsed: 'local-bm25',
    modelUsed: 'bm25-fallback',
    latencyMs: Date.now() - started,
  };
}

export function formatSystemInstruction(
  originalPrompt: string,
  result: RewriteResult,
  config: OrchestratorConfig,
): string {
  const lines: string[] = [
    `[Skill Orchestrator | mode=${config.mode} | engine=${result.providerUsed}/${result.modelUsed}]`,
    '',
    '1. Оригинальный запрос пользователя (дословно):',
    originalPrompt.trim(),
    '',
    '2. Техническая постановка (без додумывания требований):',
    result.rewrittenPrompt,
  ];

  if (result.selectedSkills.length > 0) {
    lines.push('', '3. Подобранные скиллы (прочитай релевантные SKILL.md через read_file перед выполнением):');
    for (const s of result.selectedSkills) {
      lines.push(`- ${s.name}: ${s.path} — ${s.reason}`);
    }
  }

  if (result.selectedPluginsMcp.length > 0) {
    lines.push('', '4. Релевантные плагины / MCP:');
    for (const p of result.selectedPluginsMcp) {
      lines.push(`- ${p.name}: ${p.reason}`);
    }
  }

  if (result.selectedSubagents.length > 0) {
    lines.push('', '5. Релевантные субагенты:');
    for (const a of result.selectedSubagents) {
      lines.push(`- ${a.name}: ${a.reason}`);
    }
  }

  if (result.missingCapabilityQuery) {
    lines.push(
      '',
      `6. Недостающая интеграция: проверь наличие плагина/скилла для "${result.missingCapabilityQuery}" через search_marketplace и/или find-skills и ПРЕДЛОЖИ пользователю установку (не устанавливай сторонние пакеты без подтверждения).`,
    );
  }

  if (config.mode === 'confirm_always') {
    lines.push(
      '',
      'РЕЖИМ confirm_always: сперва покажи пользователю краткую техническую постановку и список выбранных скиллов и попроси подтверждение ("ок" / "запускай") перед изменением файлов или выполнением действий.',
    );
  } else if (config.mode === 'smart_autopilot' && result.needsClarification && result.clarifyingQuestions.length > 0) {
    lines.push(
      '',
      'РЕЖИМ smart_autopilot (не хватает критичных вводных): перед тем как писать код, покажи краткую постановку и задай пользователю эти уточняющие вопросы:',
      ...result.clarifyingQuestions.map((q, idx) => `${idx + 1}. ${q}`),
    );
  } else {
    lines.push(
      '',
      `РЕЖИМ ${config.mode}: действуй сразу по технической постановке и выбранным скиллам без лишних пауз.`,
    );
  }

  return lines.join('\n');
}

export function formatUserCardMarkdown(result: RewriteResult, config: OrchestratorConfig): string {
  const modeLabel =
    config.mode === 'full_autopilot'
      ? 'Полный автопилот'
      : config.mode === 'confirm_always'
        ? 'Подтверждение промпта'
        : 'Умный автопилот';

  const skillsBadges =
    result.selectedSkills.length > 0
      ? result.selectedSkills.map((s) => `\`${s.name}\``).join(', ')
      : '_стандартный режим_';

  const extra: string[] = [];
  if (result.selectedPluginsMcp.length > 0) {
    extra.push(`**MCP/Плагины:** ${result.selectedPluginsMcp.map((p) => `\`${p.name}\``).join(', ')}`);
  }
  if (result.selectedSubagents.length > 0) {
    extra.push(`**Субагенты:** ${result.selectedSubagents.map((a) => `\`${a.name}\``).join(', ')}`);
  }

  const shortSpec = result.rewrittenPrompt.split(/\r?\n/).slice(0, 4).join('\n');

  return [
    `**✨ Skill Orchestrator** _(${modeLabel} · ${result.providerUsed}/${result.modelUsed} · ${result.latencyMs}ms)_`,
    `> ${shortSpec.replace(/\n/g, '\n> ')}`,
    `**Скиллы:** ${skillsBadges}${extra.length > 0 ? ` · ${extra.join(' · ')}` : ''}`,
  ].join('\n');
}
