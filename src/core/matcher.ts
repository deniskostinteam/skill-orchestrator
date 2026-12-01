import type {
  IndexedPlugin,
  IndexedSkill,
  IndexedSubagent,
  MatchedItem,
  SkillIndex,
} from '../config/types.js';
import { detectAttachments, expandQueryWithSynonyms } from '../indexer/synonyms.js';

const TRIVIAL_PATTERNS = [
  /^(да|нет|ок|окей|ага|угу|ладно|хорошо|супер|отлично|спасибо|благодарю|понял|принял|делай|давай|запускай|продолжай|го|поехали|подтверждаю|согласен)[.!?\s]*$/i,
  /^(yes|no|ok|okay|sure|thanks|thank you|got it|go ahead|proceed|continue|approved|lgtm|do it)[.!?\s]*$/i,
  /^\/[a-z0-9_-]+(\s|$)/i,
];

export function isTrivialOrConfirmationPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.length <= 3) return true;
  return TRIVIAL_PATTERNS.some((pat) => pat.test(trimmed));
}

export function tokenize(text: string): readonly string[] {
  return text
    .toLowerCase()
    .replace(/[^a-zа-яё0-9_-]+/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export interface MatchCandidatesResult {
  readonly skills: readonly MatchedItem<IndexedSkill>[];
  readonly plugins: readonly MatchedItem<IndexedPlugin>[];
  readonly subagents: readonly MatchedItem<IndexedSubagent>[];
  readonly detectedAttachmentKinds: readonly string[];
  readonly expandedKeywords: readonly string[];
}

export function matchCandidates(
  query: string,
  index: SkillIndex,
  options?: {
    readonly attachments?: readonly string[];
    readonly maxSkills?: number;
    readonly maxPlugins?: number;
    readonly maxSubagents?: number;
  },
): MatchCandidatesResult {
  const maxSkills = options?.maxSkills ?? 15;
  const maxPlugins = options?.maxPlugins ?? 5;
  const maxSubagents = options?.maxSubagents ?? 5;

  const attachments = detectAttachments(query, options?.attachments ?? []);
  const expanded = expandQueryWithSynonyms(query);
  const rawTokens = tokenize(query);

  const queryTerms = new Set<string>([...rawTokens, ...expanded]);
  const attachmentSkillBoosts = new Set<string>();
  const attachmentMcpBoosts = new Set<string>();
  const detectedAttachmentKinds: string[] = [];

  for (const att of attachments) {
    detectedAttachmentKinds.push(att.kind);
    for (const s of att.skillBoosts) {
      attachmentSkillBoosts.add(s.toLowerCase());
      queryTerms.add(s.toLowerCase());
    }
    for (const m of att.mcpBoosts) {
      attachmentMcpBoosts.add(m.toLowerCase());
      queryTerms.add(m.toLowerCase());
    }
  }

  const df = new Map<string, number>();
  const totalDocs = Math.max(1, index.skills.length);
  for (const skill of index.skills) {
    const seen = new Set<string>([skill.name.toLowerCase(), ...skill.tags]);
    for (const t of seen) {
      df.set(t, (df.get(t) ?? 0) + 1);
    }
  }

  const scoredSkills: MatchedItem<IndexedSkill>[] = [];
  for (const skill of index.skills) {
    const nameLower = skill.name.toLowerCase();
    const descLower = skill.description.toLowerCase();
    const tagSet = new Set(skill.tags);
    let score = 0;
    const reasons: string[] = [];

    if (attachmentSkillBoosts.has(nameLower)) {
      score += 12;
      reasons.push(`attachment:${detectedAttachmentKinds.join(',')}`);
    }

    if (expanded.includes(nameLower)) {
      score += 10;
      reasons.push(`synonym-exact:${nameLower}`);
    }

    for (const term of queryTerms) {
      if (term.length < 2) continue;
      const docFreq = df.get(term) ?? 1;
      const idf = Math.log(1 + (totalDocs - docFreq + 0.5) / (docFreq + 0.5));

      if (nameLower === term) {
        score += 8 + idf * 2;
        reasons.push(`name:${term}`);
      } else if (nameLower.includes(term) && term.length >= 3) {
        score += 4 + idf;
        reasons.push(`name-part:${term}`);
      } else if (tagSet.has(term)) {
        score += 2.2 + idf;
      } else if (term.length >= 4 && descLower.includes(term)) {
        score += 1.4 + idf * 0.5;
      }
    }

    if (score > 0) {
      const priorityMultiplier = skill.priority >= 80 ? 1.25 : skill.priority >= 60 ? 1.1 : 1.0;
      scoredSkills.push({
        item: skill,
        score: Number((score * priorityMultiplier).toFixed(2)),
        reasons: reasons.slice(0, 4),
      });
    }
  }

  scoredSkills.sort((a, b) => b.score - a.score || b.item.priority - a.item.priority);

  const scoredPlugins: MatchedItem<IndexedPlugin>[] = [];
  for (const plugin of index.plugins) {
    const text = `${plugin.name} ${plugin.description} ${plugin.mcpServers.join(' ')}`.toLowerCase();
    let score = 0;
    const reasons: string[] = [];
    for (const mcp of plugin.mcpServers) {
      if (attachmentMcpBoosts.has(mcp.toLowerCase())) {
        score += 10;
        reasons.push(`mcp-attachment:${mcp}`);
      }
    }
    for (const term of queryTerms) {
      if (term.length < 3) continue;
      if (plugin.name.toLowerCase() === term || plugin.mcpServers.some((m) => m.toLowerCase().includes(term))) {
        score += 6;
        reasons.push(`plugin:${term}`);
      } else if (text.includes(term)) {
        score += 1.5;
      }
    }
    if (score >= 3) {
      scoredPlugins.push({ item: plugin, score: Number(score.toFixed(2)), reasons: reasons.slice(0, 3) });
    }
  }
  scoredPlugins.sort((a, b) => b.score - a.score);

  const scoredSubagents: MatchedItem<IndexedSubagent>[] = [];
  for (const agent of index.subagents) {
    const text = `${agent.name} ${agent.description}`.toLowerCase();
    let score = 0;
    const reasons: string[] = [];
    for (const term of queryTerms) {
      if (term.length < 3) continue;
      if (agent.name.toLowerCase() === term) {
        score += 8;
        reasons.push(`agent:${term}`);
      } else if (agent.name.toLowerCase().includes(term) || text.includes(term)) {
        score += 2;
      }
    }
    if (score >= 4) {
      scoredSubagents.push({ item: agent, score: Number(score.toFixed(2)), reasons: reasons.slice(0, 3) });
    }
  }
  scoredSubagents.sort((a, b) => b.score - a.score);

  return {
    skills: scoredSkills.slice(0, maxSkills),
    plugins: scoredPlugins.slice(0, maxPlugins),
    subagents: scoredSubagents.slice(0, maxSubagents),
    detectedAttachmentKinds,
    expandedKeywords: expanded,
  };
}
