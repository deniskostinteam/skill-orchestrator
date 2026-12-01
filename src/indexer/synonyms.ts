export interface AttachmentRule {
  readonly kind: string;
  readonly patterns: readonly RegExp[];
  readonly skillBoosts: readonly string[];
  readonly mcpBoosts: readonly string[];
}

export const RU_EN_SYNONYMS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/презентац|слайд|выступлен|пичдек|deck/i, ['pptx', 'slides', 'presentation', 'theme-factory']],
  [/таблиц|эксел|excel|гугл\s*таблиц|spreadsheet|csv/i, ['xlsx', 'spreadsheet', 'gdrive', 'data']],
  [/ворд|документ|договор|инструкц|отчет|отчёт|docx/i, ['docx', 'doc-coauthoring', 'pdf']],
  [/пдф|pdf/i, ['pdf', 'document']],
  [/баз[аыуе]|бд|постгрес|postgres|супабейс|supabase|миграц|индекс|sql|rls|таблиц.*пользовател/i, ['supabase-postgres-best-practices', 'supabase', 'postgres-patterns', 'database-reviewer', 'supabase_mcp']],
  [/лендинг|сайт|интерфейс|дизайн|верстк|вёрстк|экран|кнопк|ui|ux|макет|красиво|оформлен/i, ['frontend-design', 'design-taste-frontend', 'ui-ux-pro-max', 'web-design-guidelines', 'impeccable', 'shadcn']],
  [/скриншот|картинк|изображен|референс|по\s+макет|фото.*сайт/i, ['image-to-code', 'frontend-design', 'ui-ux-pro-max', 'impeccable']],
  [/бренд|айдентик|логотип|гайдлайн|стил[ья]/i, ['brandkit', 'theme-factory', 'brand-voice']],
  [/компонент|shadcn|радик|tailwind|реакт|react|next\.?js|некст/i, ['shadcn', 'vercel-react-best-practices', 'react-patterns', 'frontend-patterns']],
  [/баг|ошибк|падает|сломал|не\s+работает|дебаг|отладк|краш|исключен|traceback/i, ['systematic-debugging', 'diagnosing-bugs', 'build-error-resolver']],
  [/тест|tdd|покрыт|юнит|e2e|playwright|проверк.*сайт/i, ['tdd', 'test-driven-development', 'webapp-testing', 'e2e-testing', 'verification-before-completion']],
  [/ревью|проверь\s+код|аудит\s+код|перед\s+мерж|pr|pull\s*request/i, ['code-review', 'requesting-code-review', 'code-reviewer', 'security-reviewer']],
  [/архитектур|рефакторинг|связанност|модул|доменн|сущност|схем.*данных/i, ['improve-codebase-architecture', 'codebase-design', 'domain-modeling', 'architect']],
  [/иде[яию]|опрос|проинтервью|прожар|мозговой|штурм|обсуд/i, ['grilling', 'grill-me', 'brainstorming']],
  [/тз|спецификац|план|карт[ау]\s+проект|разбей\s+на\s+задач|тикет|этап/i, ['to-spec', 'writing-plans', 'to-tickets', 'wayfinder', 'executing-plans']],
  [/прототип|черновик|быстро\s+провер|mvp|демо|калькулятор|дашборд/i, ['prototype', 'web-artifacts-builder', 'generative_ui']],
  [/проще|упрост|лишн.*код|без\s+оверинжин|yagni|ponytail/i, ['ponytail', 'code-simplifier']],
  [/переда[йть]\s+контекст|новый\s+чат|handoff|итог\s+сесси/i, ['handoff', 'unified-memory']],
  [/скилл|навык|плагин|найти\s+инструмент|расширен/i, ['find-skills', 'skill-creator', 'skill-scout', 'plugin']],
  [/mcp|мсп|сервер.*инструмент|подключ.*api/i, ['mcp-builder', 'mcp-app-development', 'mcp-server-patterns']],
  [/сео|seo|поисков|индексац|метатег/i, ['seo-audit', 'seo', 'seo-specialist']],
  [/копирайт|текст.*сайт|продающ|лендинг.*текст|оффер|рассылк|реклам/i, ['copywriting', 'content-engine', 'marketing-agent']],
  [/исслед|изучи\s+код|разберись|истори.*проект/i, ['research', 'code-explorer']],
  [/научи|объясни|обучен|как\s+устроен/i, ['teach']],
  [/безопасност|уязвимост|секрет|токен|аутентификац|авторизац|xss|sql\s*injection/i, ['security-review', 'security-reviewer']],
  [/гугл\s*диск|google\s*drive|docs\.google\.com|drive\.google\.com/i, ['gdrive']],
  [/субагент|параллельн|несколько\s+агент/i, ['subagent-driven-development', 'dispatching-parallel-agents', 'run-workflow']],
  [/ветк|worktree|мерж|merge|коммит|git/i, ['using-git-worktrees', 'finishing-a-development-branch', 'git-workflow', 'conventional-commit-review']],
];

export const MULTIMODAL_ATTACHMENT_RULES: readonly AttachmentRule[] = [
  {
    kind: 'image',
    patterns: [/\.(png|jpe?g|webp|gif|svg|avif|bmp)\b/i, /\b(screenshot|mockup|wireframe|figma|макет|скриншот)\b/i],
    skillBoosts: ['image-to-code', 'frontend-design', 'ui-ux-pro-max', 'design-taste-frontend', 'impeccable'],
    mcpBoosts: ['mobbin_mobbin'],
  },
  {
    kind: 'spreadsheet',
    patterns: [/\.(xlsx|xls|csv|tsv|ods)\b/i, /docs\.google\.com\/spreadsheets/i],
    skillBoosts: ['xlsx', 'gdrive'],
    mcpBoosts: [],
  },
  {
    kind: 'word_doc',
    patterns: [/\.(docx|doc|rtf)\b/i, /docs\.google\.com\/document/i],
    skillBoosts: ['docx', 'doc-coauthoring', 'gdrive'],
    mcpBoosts: [],
  },
  {
    kind: 'presentation',
    patterns: [/\.(pptx|ppt|key)\b/i, /docs\.google\.com\/presentation/i],
    skillBoosts: ['pptx', 'theme-factory', 'gdrive'],
    mcpBoosts: [],
  },
  {
    kind: 'pdf',
    patterns: [/\.pdf\b/i],
    skillBoosts: ['pdf'],
    mcpBoosts: [],
  },
  {
    kind: 'database_sql',
    patterns: [/\.sql\b/i, /migrations?\//i, /supabase\//i],
    skillBoosts: ['supabase-postgres-best-practices', 'supabase', 'postgres-patterns'],
    mcpBoosts: ['supabase_mcp'],
  },
  {
    kind: 'react_ui',
    patterns: [/\.(tsx|jsx)\b/i, /components\.json\b/i],
    skillBoosts: ['vercel-react-best-practices', 'shadcn', 'web-design-guidelines', 'react-patterns'],
    mcpBoosts: ['context7'],
  },
];

export function detectAttachments(text: string, explicitAttachments: readonly string[] = []): readonly AttachmentRule[] {
  const combined = `${text}\n${explicitAttachments.join('\n')}`;
  return MULTIMODAL_ATTACHMENT_RULES.filter((rule) =>
    rule.patterns.some((pat) => pat.test(combined)),
  );
}

export function expandQueryWithSynonyms(text: string): readonly string[] {
  const expanded = new Set<string>();
  for (const [pattern, words] of RU_EN_SYNONYMS) {
    if (pattern.test(text)) {
      for (const word of words) {
        expanded.add(word.toLowerCase());
      }
    }
  }
  return Array.from(expanded);
}
