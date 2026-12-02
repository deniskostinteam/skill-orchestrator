import type {
  IndexedPlugin,
  IndexedSkill,
  IndexedSubagent,
  MatchedItem,
  OrchestratorConfig,
  SkillIndex,
} from '../config/types.js';
import { expandPromptConcepts, detectWorkspaceSignals } from '../indexer/synonyms.js';
import { stemToken, tokenizeAndStem, tokenizeRaw } from './stemmer.js';

export interface MatchResult {
  readonly skills: readonly MatchedItem<IndexedSkill>[];
  readonly manualCommandHints: readonly IndexedSkill[];
  readonly dedupedOutSkills: readonly string[];
  readonly plugins: readonly MatchedItem<IndexedPlugin>[];
  readonly subagents: readonly MatchedItem<IndexedSubagent>[];
  readonly expandedConcepts: readonly string[];
  readonly workspaceSignals: readonly string[];
}

export interface MatchOptions {
  readonly topSkills?: number;
  readonly topPlugins?: number;
  readonly topSubagents?: number;
  readonly minSkillScore?: number;
  readonly workspacePaths?: readonly string[];
  readonly config?: Partial<Pick<OrchestratorConfig, 'pinnedSkills' | 'blockedSkills' | 'customSynonyms'>>;
  readonly nowMs?: number;
}

const CONFIRMATION_PHRASES: ReadonlySet<string> = new Set([
  'ok', 'okay', 'yes', 'yep', 'yeah', 'sure', 'go', 'ahead', 'go ahead', 'proceed', 'continue',
  'thanks', 'thank', 'you', 'thank you', 'thx', 'done', 'lgtm', 'approved', 'approve', 'good',
  'great', 'sounds', 'sounds good', 'fine', 'alright', 'cool',
  'да', 'ок', 'окей', 'ага', 'угу', 'хорошо', 'ладно', 'понял', 'понятно', 'ясно',
  'давай', 'продолжай', 'делай', 'приступай', 'поехали', 'согласен', 'принято', 'спасибо', 'спс',
  'ок давай', 'да давай', 'да продолжай', 'ок продолжай', 'хорошо давай', 'ладно давай',
  'да делай', 'ок делай', 'да приступай', 'ok go', 'ok proceed', 'yes proceed', 'yes continue',
  'ok continue', 'sure go ahead', 'yes please', 'да пожалуйста',
]);

/**
 * Checks whether a prompt is purely a short conversational acknowledgement/confirmation.
 * Intentionally does NOT drop short technical terms like "SQL", "баг", "git", "CI".
 */
export function isTrivialOrConfirmationPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return true;

  const normalized = trimmed
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return true;
  if (CONFIRMATION_PHRASES.has(normalized)) return true;

  const words = normalized.split(' ');
  if (words.length <= 5 && words.every((w) => CONFIRMATION_PHRASES.has(w))) {
    return true;
  }

  return false;
}

interface PreparedSkillDoc {
  readonly skill: IndexedSkill;
  readonly nameLower: string;
  readonly nameParts: ReadonlySet<string>;
  readonly nameTf: ReadonlyMap<string, number>;
  readonly keywordTf: ReadonlyMap<string, number>;
  readonly descTf: ReadonlyMap<string, number>;
  readonly nameLen: number;
  readonly keywordLen: number;
  readonly descLen: number;
  readonly allStemSet: ReadonlySet<string>;
}

interface Bm25Corpus {
  readonly docs: readonly PreparedSkillDoc[];
  readonly df: ReadonlyMap<string, number>;
  readonly avgNameLen: number;
  readonly avgKeywordLen: number;
  readonly avgDescLen: number;
}

const corpusByHash = new Map<string, Bm25Corpus>();
const MAX_CORPUS_CACHE = 8;

function buildTfMap(tokens: readonly string[]): ReadonlyMap<string, number> {
  const map = new Map<string, number>();
  for (const t of tokens) {
    map.set(t, (map.get(t) ?? 0) + 1);
  }
  return map;
}

function prepareCorpus(index: SkillIndex): Bm25Corpus {
  const cacheKey = `${index.registryHash}:${index.skills.length}`;
  const cached = corpusByHash.get(cacheKey);
  if (cached && cached.docs.length === index.skills.length) return cached;

  const docs: PreparedSkillDoc[] = [];
  const df = new Map<string, number>();
  let totalName = 0;
  let totalKw = 0;
  let totalDesc = 0;

  for (const skill of index.skills) {
    const nameStems = tokenizeAndStem(skill.name);
    const keywordStems = tokenizeAndStem([...skill.keywords, ...skill.tags, ...skill.attachmentTriggers].join(' '));
    const descStems = tokenizeAndStem(skill.description);
    const nameTf = buildTfMap(nameStems);
    const keywordTf = buildTfMap(keywordStems);
    const descTf = buildTfMap(descStems);
    const allStemSet = new Set<string>([...nameTf.keys(), ...keywordTf.keys(), ...descTf.keys()]);

    const nameLen = Math.max(1, nameStems.length);
    const keywordLen = Math.max(1, keywordStems.length);
    const descLen = Math.max(1, descStems.length);

    totalName += nameLen;
    totalKw += keywordLen;
    totalDesc += descLen;

    for (const term of allStemSet) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }

    const nameLower = skill.name.toLowerCase();
    docs.push({
      skill,
      nameLower,
      nameParts: new Set(nameLower.split(/[-_]+/)),
      nameTf,
      keywordTf,
      descTf,
      nameLen,
      keywordLen,
      descLen,
      allStemSet,
    });
  }

  const n = Math.max(1, docs.length);
  const corpus: Bm25Corpus = {
    docs,
    df,
    avgNameLen: totalName / n,
    avgKeywordLen: totalKw / n,
    avgDescLen: totalDesc / n,
  };
  if (corpusByHash.size >= MAX_CORPUS_CACHE) {
    const oldest = corpusByHash.keys().next().value;
    if (oldest) corpusByHash.delete(oldest);
  }
  corpusByHash.set(cacheKey, corpus);
  return corpus;
}

function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) {
    if (b.has(x)) inter += 1;
  }
  return inter / (a.size + b.size - inter);
}

function isSkillEligible(
  skill: IndexedSkill,
  blocked: ReadonlySet<string>,
  nowMs: number,
): boolean {
  if (blocked.has(skill.name) || blocked.has(skill.id)) return false;
  if (skill.lifecycle === 'deprecated') return false;
  if (skill.expiresAt) {
    const exp = Date.parse(skill.expiresAt);
    if (Number.isFinite(exp) && exp < nowMs) return false;
  }
  return true;
}

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[a-zа-яё0-9_-]/i.test(ch);
}

function normalizeNameMatch(promptLower: string, nameLower: string): boolean {
  if (!nameLower) return false;
  let idx = promptLower.indexOf(nameLower);
  while (idx !== -1) {
    const before = idx > 0 ? promptLower[idx - 1] : undefined;
    const after = promptLower[idx + nameLower.length];
    if (!isWordChar(before) && !isWordChar(after)) {
      return true;
    }
    idx = promptLower.indexOf(nameLower, idx + 1);
  }
  return false;
}

export function matchCatalog(
  prompt: string,
  index: SkillIndex,
  options: MatchOptions = {},
): MatchResult {
  const topSkills = options.topSkills ?? 8;
  const topPlugins = options.topPlugins ?? 4;
  const topSubagents = options.topSubagents ?? 4;
  const minSkillScore = options.minSkillScore ?? 2.0;
  const nowMs = options.nowMs ?? Date.now();

  const promptLower = prompt.toLowerCase();
  const rawTokens = tokenizeRaw(prompt);
  const queryStems = tokenizeAndStem(prompt);
  const expandedConcepts = expandPromptConcepts(prompt, options.config?.customSynonyms);
  const workspaceSignals = detectWorkspaceSignals(options.workspacePaths ?? []);

  const conceptStems = expandedConcepts.map(stemToken).filter((s) => s.length >= 2);
  const signalStems = workspaceSignals.map(stemToken).filter((s) => s.length >= 2);

  // Build weighted query term map: direct prompt stems have weight 1.0, expanded concepts 0.65, workspace signals 0.25
  const queryWeights = new Map<string, number>();
  for (const s of queryStems) {
    queryWeights.set(s, Math.max(queryWeights.get(s) ?? 0, 1.0));
  }
  for (const s of conceptStems) {
    queryWeights.set(s, Math.max(queryWeights.get(s) ?? 0, 0.65));
  }
  for (const s of signalStems) {
    queryWeights.set(s, Math.max(queryWeights.get(s) ?? 0, 0.25));
  }

  const pinnedSet = new Set(options.config?.pinnedSkills ?? []);
  const blockedSet = new Set(options.config?.blockedSkills ?? []);

  const corpus = prepareCorpus(index);
  const N = Math.max(5, corpus.docs.length);

  // BM25F field weights and parameters
  const k1 = 1.2;
  const b = 0.75;
  const W_NAME = 3.0;
  const W_KW = 2.2;
  const W_DESC = 1.0;

  const queryEntries = Array.from(queryWeights.entries());
  const shortRawTokens = rawTokens.filter((r) => r.length >= 2 && r.length <= 5);
  const scoredAuto: { readonly doc: PreparedSkillDoc; readonly score: number; readonly reasons: string[] }[] = [];
  const scoredManual: { readonly doc: PreparedSkillDoc; readonly score: number }[] = [];

  for (const doc of corpus.docs) {
    const { skill } = doc;
    if (!isSkillEligible(skill, blockedSet, nowMs)) continue;

    const reasons: string[] = [];
    let score = 0;

    if (normalizeNameMatch(promptLower, doc.nameLower)) {
      score += 14.0;
      reasons.push(`exact:${skill.name}`);
    }

    let bm25Score = 0;
    const matchedTerms: string[] = [];
    const nameLenNorm = 1 - b + b * (doc.nameLen / corpus.avgNameLen);
    const kwLenNorm = 1 - b + b * (doc.keywordLen / corpus.avgKeywordLen);
    const descLenNorm = 1 - b + b * (doc.descLen / corpus.avgDescLen);

    for (const [term, qWeight] of queryEntries) {
      if (!doc.allStemSet.has(term)) continue;
      const tfName = doc.nameTf.get(term) ?? 0;
      const tfKw = doc.keywordTf.get(term) ?? 0;
      const tfDesc = doc.descTf.get(term) ?? 0;
      const pseudoTf =
        W_NAME * (tfName / nameLenNorm) +
        W_KW * (tfKw / kwLenNorm) +
        W_DESC * (tfDesc / descLenNorm);

      if (pseudoTf <= 0) continue;

      const dfVal = corpus.df.get(term) ?? 1;
      const effDf = Math.min(dfVal, N - 1);
      const idf = Math.log(1 + (N - effDf + 0.5) / (effDf + 0.5));
      const termContrib = qWeight * idf * ((pseudoTf * (k1 + 1)) / (pseudoTf + k1));
      bm25Score += termContrib;

      if (matchedTerms.length < 4 && qWeight >= 0.65) {
        matchedTerms.push(term);
      }
    }

    score += bm25Score;
    if (matchedTerms.length > 0) {
      reasons.push(`bm25f:${matchedTerms.join(',')}`);
    }

    for (const raw of shortRawTokens) {
      if (doc.nameParts.has(raw)) {
        score += 2.5;
        reasons.push(`acronym:${raw}`);
      }
    }

    if (score > 0) {
      score += Math.min(1.2, Math.max(0, skill.priority) / 100);
    }

    const isPinned = pinnedSet.has(skill.name) || pinnedSet.has(skill.id);
    if (isPinned) {
      score = Math.max(score + 5.0, minSkillScore + 5.0);
      reasons.push('pinned');
    }

    if (score > 0 && skill.tokenEstimate > 1000) {
      const penaltyFactor = Math.max(0.75, 1 / (1 + 0.05 * Math.max(0, skill.tokenEstimate / 1000 - 1)));
      score *= penaltyFactor;
    }

    if (score < minSkillScore) continue;

    if (skill.manualOnly) {
      scoredManual.push({ doc, score });
    } else {
      scoredAuto.push({ doc, score, reasons });
    }
  }

  scoredAuto.sort((a, b) => b.score - a.score || b.doc.skill.priority - a.doc.skill.priority);
  scoredManual.sort((a, b) => b.score - a.score);

  // Cross-host name dedup + conflict_with exclusion + MMR diversity selection
  const selectedSkills: MatchedItem<IndexedSkill>[] = [];
  const selectedDocs: PreparedSkillDoc[] = [];
  const seenNames = new Set<string>();
  const excludedByConflict = new Set<string>();
  const dedupedOutSkills: string[] = [];

  const pool = scoredAuto.slice(0, Math.max(24, topSkills * 4));
  while (selectedSkills.length < topSkills && pool.length > 0) {
    let bestIdx = -1;
    let bestMmr = -Infinity;

    for (let i = 0; i < pool.length; i += 1) {
      const cand = pool[i]!;
      const name = cand.doc.skill.name;
      if (seenNames.has(name) || excludedByConflict.has(name)) continue;

      let maxSim = 0;
      for (const prev of selectedDocs) {
        const sim = jaccardSimilarity(cand.doc.allStemSet, prev.allStemSet);
        if (sim > maxSim) maxSim = sim;
      }

      // Skip near-duplicate skill descriptions (>0.82 Jaccard overlap)
      if (maxSim > 0.82 && !pinnedSet.has(name) && !pinnedSet.has(cand.doc.skill.id)) {
        dedupedOutSkills.push(cand.doc.skill.id);
        seenNames.add(name);
        continue;
      }

      const mmrScore = 0.8 * cand.score - 0.2 * maxSim * cand.score;
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) break;
    const chosen = pool.splice(bestIdx, 1)[0]!;
    selectedSkills.push({
      item: chosen.doc.skill,
      score: Number(chosen.score.toFixed(3)),
      reasons: chosen.reasons,
    });
    selectedDocs.push(chosen.doc);
    seenNames.add(chosen.doc.skill.name);
    for (const c of chosen.doc.skill.conflictWith) {
      excludedByConflict.add(c);
    }
  }

  // Record remaining same-name duplicates from lower-priority hosts in dedupedOutSkills
  for (const rem of scoredAuto) {
    if (
      seenNames.has(rem.doc.skill.name) &&
      !selectedSkills.some((s) => s.item.id === rem.doc.skill.id) &&
      !dedupedOutSkills.includes(rem.doc.skill.id)
    ) {
      dedupedOutSkills.push(rem.doc.skill.id);
    }
  }

  const manualCommandHints = scoredManual
    .slice(0, 2)
    .map((m) => m.doc.skill);

  // Match plugins & MCP servers using stemmed overlap
  const queryTermList = Array.from(queryWeights.entries());
  const matchedPlugins: MatchedItem<IndexedPlugin>[] = [];
  for (const plugin of index.plugins) {
    const stems = new Set(tokenizeAndStem(`${plugin.name} ${plugin.description} ${plugin.mcpServers.join(' ')}`));
    let score = 0;
    const reasons: string[] = [];
    if (normalizeNameMatch(promptLower, plugin.name.toLowerCase())) {
      score += 10;
      reasons.push(`exact:${plugin.name}`);
    }
    for (const [term, w] of queryTermList) {
      if (stems.has(term)) {
        score += 2.2 * w;
        if (reasons.length < 3) reasons.push(term);
      }
    }
    if (score >= 2.2) {
      matchedPlugins.push({ item: plugin, score: Number(score.toFixed(3)), reasons });
    }
  }
  matchedPlugins.sort((a, b) => b.score - a.score);

  // Match subagents using stemmed overlap
  const matchedSubagents: MatchedItem<IndexedSubagent>[] = [];
  for (const sa of index.subagents) {
    const stems = new Set(tokenizeAndStem(`${sa.name} ${sa.description}`));
    let score = 0;
    const reasons: string[] = [];
    if (normalizeNameMatch(promptLower, sa.name.toLowerCase())) {
      score += 10;
      reasons.push(`exact:${sa.name}`);
    }
    for (const [term, w] of queryTermList) {
      if (stems.has(term)) {
        score += 2.0 * w;
        if (reasons.length < 3) reasons.push(term);
      }
    }
    if (score >= 2.2) {
      matchedSubagents.push({ item: sa, score: Number(score.toFixed(3)), reasons });
    }
  }
  matchedSubagents.sort((a, b) => b.score - a.score);

  return {
    skills: selectedSkills,
    manualCommandHints,
    dedupedOutSkills: dedupedOutSkills.slice(0, 6),
    plugins: matchedPlugins.slice(0, topPlugins),
    subagents: matchedSubagents.slice(0, topSubagents),
    expandedConcepts,
    workspaceSignals,
  };
}
