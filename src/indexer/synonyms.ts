import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface SynonymRule {
  readonly words?: readonly string[];
  readonly prefixes?: readonly string[];
  readonly concepts: readonly string[];
}

/**
 * Vendor-neutral bilingual RU/EN concept expansion with O(1) word-set & prefix matching.
 * Zero RegExp compilation overhead and zero substring false positives
 * ("build" != "ui", "digit" != "git", "планшет" != "план").
 */
export const SYNONYM_RULES: readonly SynonymRule[] = [
  {
    words: ['ui', 'ux', 'дизайн', 'frontend', 'css', 'tailwind', 'glassmorphism'],
    prefixes: ['интерфейс', 'верстк', 'лендинг', 'дашборд', 'кнопк', 'макет', 'гласморф', 'стил'],
    concepts: ['frontend', 'design', 'interface', 'ui', 'ux', 'component', 'layout', 'css'],
  },
  {
    words: ['bug', 'debug', 'crash', 'error', 'exception', 'traceback', 'regression', 'fix', 'не работает'],
    prefixes: ['баг', 'ошибк', 'сломал', 'падает', 'упал', 'отлад', 'дебаг', 'тормоз', 'завис'],
    concepts: ['debug', 'debugging', 'diagnose', 'bug', 'fix', 'error', 'root-cause', 'systematic'],
  },
  {
    words: ['tdd', 'pytest', 'vitest', 'jest', 'playwright', 'e2e', 'unit'],
    prefixes: ['тест', 'покрыт'],
    concepts: ['test', 'testing', 'tdd', 'verification', 'spec', 'coverage', 'e2e', 'playwright'],
  },
  {
    words: ['code review', 'pr review', 'pull request', 'проверь код', 'аудит кода'],
    prefixes: ['ревью'],
    concepts: ['code-review', 'review', 'quality', 'audit', 'maintainability'],
  },
  {
    words: ['security', 'owasp', 'xss', 'csrf', 'ssrf', 'jwt', 'oauth', 'auth'],
    prefixes: ['безопасн', 'уязвим', 'авториз', 'аутентифик'],
    concepts: ['security', 'audit', 'vulnerability', 'owasp', 'auth', 'review'],
  },
  {
    words: ['план', 'дорожная карта', 'roadmap', 'plan', 'planning', 'architecture', 'blueprint', 'spec', 'тз'],
    prefixes: ['спланир', 'архитектур', 'декомпоз', 'спроектир'],
    concepts: ['plan', 'planning', 'architecture', 'design', 'spec', 'brainstorming'],
  },
  {
    words: ['grill', 'brainstorm', 'council', 'tradeoff', 'разбери идею'],
    prefixes: ['опрос', 'уточн', 'покритик', 'поспорь'],
    concepts: ['grilling', 'brainstorming', 'interview', 'clarify', 'council'],
  },
  {
    words: ['sql', 'postgres', 'postgresql', 'mysql', 'sqlite', 'supabase', 'prisma', 'бд', 'schema', 'database', 'база данных', 'базу данных'],
    prefixes: ['миграц', 'запрос'],
    concepts: ['postgres', 'database', 'sql', 'migration', 'schema', 'query', 'supabase'],
  },
  {
    words: ['git', 'commit', 'branch', 'merge', 'rebase', 'worktree', 'github'],
    prefixes: ['коммит', 'ветк', 'мерж', 'пулл', 'гитхаб'],
    concepts: ['git', 'commit', 'branch', 'workflow', 'worktree', 'pr', 'conventional'],
  },
  {
    words: ['docker', 'kubernetes', 'k8s', 'terraform', 'ci', 'cd', 'deploy'],
    prefixes: ['депло', 'контейнер', 'докер'],
    concepts: ['docker', 'deploy', 'deployment', 'kubernetes', 'ci', 'infrastructure'],
  },
  {
    words: ['mcp', 'skill', 'plugin', 'hook'],
    prefixes: ['плагин', 'скилл', 'хук'],
    concepts: ['mcp', 'skill', 'plugin', 'customization', 'hook'],
  },
  {
    words: [
      'react', 'nextjs', 'next.js', 'vue', 'nuxt', 'vite', 'typescript', 'node', 'nodejs',
      'express', 'nestjs', 'python', 'django', 'fastapi', 'golang', 'rust', 'swift', 'kotlin',
      'flutter', 'laravel',
    ],
    concepts: ['patterns', 'framework', 'backend', 'frontend'],
  },
  {
    words: ['api', 'rest', 'graphql', 'endpoint', 'backend'],
    prefixes: ['эндпоинт', 'бэкенд'],
    concepts: ['api', 'rest', 'backend', 'endpoint', 'design'],
  },
  {
    words: ['doc', 'docs', 'documentation', 'readme', 'research'],
    prefixes: ['документац', 'исслед'],
    concepts: ['documentation', 'docs', 'research', 'lookup', 'context7'],
  },
  {
    words: ['refactor', 'cleanup', 'dead code'],
    prefixes: ['рефактор', 'упрост', 'почист'],
    concepts: ['refactor', 'cleanup', 'simplify', 'code-quality'],
  },
  {
    words: ['perf', 'performance', 'benchmark', 'latency'],
    prefixes: ['оптимиз', 'производительн', 'ускор', 'бенчмарк'],
    concepts: ['performance', 'optimize', 'benchmark', 'latency', 'profiling'],
  },
  {
    words: ['seo', 'marketing'],
    prefixes: ['маркетинг', 'контент', 'копирайт', 'пост'],
    concepts: ['seo', 'marketing', 'content', 'copywriting'],
  },
  {
    words: ['a11y', 'wcag', 'accessibility'],
    prefixes: ['доступност'],
    concepts: ['accessibility', 'a11y', 'wcag', 'ui'],
  },
  {
    words: ['pdf', 'docx', 'xlsx', 'pptx'],
    prefixes: ['презентац', 'таблиц'],
    concepts: ['pdf', 'docx', 'xlsx', 'pptx', 'document'],
  },
];

function matchWord(word: string, norm: string, wordSet: ReadonlySet<string>): boolean {
  if (word.includes(' ')) {
    return norm.includes(` ${word} `);
  }
  return wordSet.has(word);
}

function matchPrefix(prefix: string, norm: string, wordList: readonly string[]): boolean {
  if (prefix.includes(' ')) {
    return norm.includes(` ${prefix}`);
  }
  for (let i = 0; i < wordList.length; i += 1) {
    if (wordList[i]!.startsWith(prefix)) return true;
  }
  return false;
}

export function expandPromptConcepts(
  prompt: string,
  customSynonyms?: Readonly<Record<string, readonly string[]>>,
): readonly string[] {
  const cleaned = prompt
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9.+-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const norm = ` ${cleaned} `;
  const wordList = cleaned.split(' ');
  const wordSet = new Set(wordList);
  const concepts = new Set<string>();

  for (const rule of SYNONYM_RULES) {
    let matched = false;
    if (rule.words) {
      for (const w of rule.words) {
        if (matchWord(w, norm, wordSet)) {
          matched = true;
          break;
        }
      }
    }
    if (!matched && rule.prefixes) {
      for (const p of rule.prefixes) {
        if (matchPrefix(p, norm, wordList)) {
          matched = true;
          break;
        }
      }
    }
    if (matched) {
      for (const c of rule.concepts) concepts.add(c);
    }
  }

  if (customSynonyms) {
    for (const [rawTrigger, extras] of Object.entries(customSynonyms)) {
      const trigger = rawTrigger.trim().toLowerCase().replace(/ё/g, 'е');
      if (!trigger) continue;
      if (matchWord(trigger, norm, wordSet)) {
        for (const extra of extras) {
          if (extra.trim()) concepts.add(extra.trim().toLowerCase());
        }
      }
    }
  }

  return Array.from(concepts);
}

const wsSignalCache = new Map<string, { readonly expiresAt: number; readonly signals: readonly string[] }>();
const WS_SIGNAL_TTL_MS = 5000;
const MAX_WS_SIGNAL_CACHE = 16;

/**
 * Inspects workspace manifest files (fast shallow checks with 5s memoization) to produce weak domain tie-breaker signals.
 */
export function detectWorkspaceSignals(workspacePaths: readonly string[]): readonly string[] {
  if (workspacePaths.length === 0) return [];
  const cacheKey = workspacePaths.join('\0');
  const now = Date.now();
  const cached = wsSignalCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.signals;
  }

  const signals = new Set<string>();

  for (const ws of workspacePaths) {
    if (!ws || !existsSync(ws)) continue;

    const pkgPath = join(ws, 'package.json');
    if (existsSync(pkgPath)) {
      signals.add('nodejs');
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
        const names = Object.keys(deps).map((k) => k.toLowerCase());
        if (names.some((n) => n === 'typescript' || n.startsWith('@types/'))) signals.add('typescript');
        if (names.some((n) => n === 'react' || n === 'react-dom')) signals.add('react');
        if (names.some((n) => n === 'next')) signals.add('nextjs');
        if (names.some((n) => n === 'vue')) signals.add('vue');
        if (names.some((n) => n === 'nuxt')) signals.add('nuxt');
        if (names.some((n) => n === 'vite')) signals.add('vite');
        if (names.some((n) => n.includes('playwright'))) signals.add('playwright');
        if (names.some((n) => n === 'prisma' || n === '@prisma/client')) signals.add('prisma');
        if (names.some((n) => n === '@supabase/supabase-js')) signals.add('supabase');
        if (names.some((n) => n === 'express' || n === '@nestjs/core')) signals.add('backend');
      } catch {
        // Ignore malformed package.json
      }
    }

    if (existsSync(join(ws, 'tsconfig.json'))) signals.add('typescript');
    if (existsSync(join(ws, 'pyproject.toml')) || existsSync(join(ws, 'requirements.txt'))) {
      signals.add('python');
      try {
        const pyText = existsSync(join(ws, 'pyproject.toml'))
          ? readFileSync(join(ws, 'pyproject.toml'), 'utf8').toLowerCase()
          : readFileSync(join(ws, 'requirements.txt'), 'utf8').toLowerCase();
        if (pyText.includes('django')) signals.add('django');
        if (pyText.includes('fastapi')) signals.add('fastapi');
        if (pyText.includes('pytest')) signals.add('pytest');
      } catch {
        // Ignore read error
      }
    }
    if (existsSync(join(ws, 'Cargo.toml'))) signals.add('rust');
    if (existsSync(join(ws, 'go.mod'))) signals.add('golang');
    if (existsSync(join(ws, 'Dockerfile')) || existsSync(join(ws, 'docker-compose.yml'))) signals.add('docker');
    if (existsSync(join(ws, 'composer.json'))) signals.add('laravel');
    if (existsSync(join(ws, 'pubspec.yaml'))) signals.add('flutter');
    if (existsSync(join(ws, 'Package.swift'))) signals.add('swift');
  }

  const out = Array.from(signals);
  if (wsSignalCache.size >= MAX_WS_SIGNAL_CACHE) {
    const oldest = wsSignalCache.keys().next().value;
    if (oldest !== undefined) wsSignalCache.delete(oldest);
  }
  wsSignalCache.set(cacheKey, { expiresAt: now + WS_SIGNAL_TTL_MS, signals: out });
  return out;
}
