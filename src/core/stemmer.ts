const STOPWORDS_EN: ReadonlySet<string> = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by', 'can', 'could',
  'did', 'do', 'does', 'for', 'from', 'had', 'has', 'have', 'here', 'how', 'i', 'if', 'in',
  'into', 'is', 'it', 'its', 'just', 'let', 'make', 'me', 'my', 'need', 'no', 'not', 'now',
  'of', 'on', 'or', 'our', 'out', 'please', 'should', 'so', 'some', 'that', 'the', 'their',
  'them', 'then', 'there', 'these', 'they', 'this', 'to', 'up', 'us', 'use', 'using', 'want',
  'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would',
  'you', 'your',
]);

const STOPWORDS_RU: ReadonlySet<string> = new Set([
  'а', 'без', 'более', 'будет', 'будто', 'бы', 'был', 'была', 'были', 'было', 'быть', 'в',
  'вам', 'вас', 'ведь', 'весь', 'во', 'вот', 'все', 'всё', 'всего', 'всех', 'вы', 'где',
  'да', 'давай', 'давайте', 'даже', 'для', 'до', 'другой', 'его', 'ее', 'её', 'если', 'есть',
  'еще', 'ещё', 'же', 'за', 'здесь', 'и', 'из', 'или', 'им', 'их', 'к', 'как', 'какой',
  'когда', 'конечно', 'кто', 'ли', 'либо', 'мне', 'может', 'можно', 'мой', 'мы', 'на', 'над',
  'надо', 'нам', 'нас', 'не', 'него', 'нее', 'неё', 'нет', 'ни', 'нибудь', 'них', 'но', 'ну',
  'нужно', 'о', 'об', 'один', 'он', 'она', 'они', 'оно', 'от', 'очень', 'по', 'под', 'пожалуйста',
  'после', 'потом', 'потому', 'почти', 'при', 'про', 'просто', 'раз', 'с', 'сам', 'свой',
  'себе', 'себя', 'сейчас', 'скажи', 'сделай', 'со', 'совсем', 'так', 'такой', 'там', 'тебе',
  'тебя', 'тем', 'теперь', 'то', 'тогда', 'того', 'тоже', 'только', 'том', 'тот', 'тут', 'ты',
  'у', 'уже', 'хочу', 'хотя', 'чего', 'чем', 'через', 'что', 'чтоб', 'чтобы', 'чуть', 'эти',
  'это', 'этого', 'этой', 'этом', 'этот', 'эту', 'я',
]);

const RU_VOWELS = /[аеиоуыэюя]/i;

const RU_ENDINGS: readonly string[] = [
  'ироваться', 'оваться', 'еваться', 'ываться', 'иваться', 'аться', 'яться', 'иться', 'еться', 'уться',
  'ировать', 'овать', 'евать', 'ывать', 'ивать',
  'ающий', 'яющий', 'ующий', 'ющий', 'ащий', 'ящий', 'вший', 'ший',
  'ением', 'анием', 'янием', 'остью', 'остей', 'остях', 'остям', 'ости', 'ость',
  'ения', 'ания', 'яния', 'ение', 'ание', 'яние', 'ений', 'аний', 'яний', 'ению', 'анию', 'ении', 'ании',
  'иями', 'ьями', 'ами', 'ями', 'иях', 'ьях', 'иям', 'ьям',
  'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ый', 'ий', 'ой',
  'ешь', 'ишь', 'ете', 'ите', 'ают', 'яют', 'уют', 'ют', 'ат', 'ят', 'ет', 'ит', 'ал', 'ял', 'ил', 'ел',
  'ов', 'ев', 'ей', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ую', 'юю', 'ью', 'ию', 'ия', 'ии', 'ие',
  'ть', 'ти', 'ся', 'сь', 'а', 'я', 'о', 'е', 'у', 'ю', 'ы', 'и', 'ь', 'й',
];

/**
 * Lightweight zero-dependency Russian Snowball-style stemmer.
 * Normalizes `ё` -> `е` and strips inflectional suffixes while keeping stems >= 3 chars.
 */
export function stemRussian(raw: string): string {
  const word = raw.toLowerCase().replace(/ё/g, 'е');
  if (word.length <= 3) return word;
  const vowelIdx = word.search(RU_VOWELS);
  if (vowelIdx < 0) return word;
  const rvStart = vowelIdx + 1;
  if (rvStart >= word.length) return word;

  for (const suffix of RU_ENDINGS) {
    if (word.endsWith(suffix)) {
      const candidate = word.slice(0, word.length - suffix.length);
      if (candidate.length >= Math.max(3, rvStart)) {
        return candidate;
      }
    }
  }
  return word;
}

/**
 * Lightweight zero-dependency English Porter/Snowball-style stemmer.
 */
export function stemEnglish(raw: string): string {
  let w = raw.toLowerCase();
  if (w.length <= 3) return w;

  // Plurals & past/progressive forms
  if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is') && w.length > 3) {
    w = w.slice(0, -1);
  }

  if (w.endsWith('ational') && w.length > 8) w = `${w.slice(0, -5)}e`;
  else if (w.endsWith('ization') && w.length > 8) w = `${w.slice(0, -5)}e`;
  else if (w.endsWith('ation') && w.length > 6) w = `${w.slice(0, -3)}e`;
  else if (w.endsWith('ment') && w.length > 6) w = w.slice(0, -4);
  else if (w.endsWith('ness') && w.length > 6) w = w.slice(0, -4);
  else if (w.endsWith('able') && w.length > 6) w = w.slice(0, -4);
  else if (w.endsWith('ible') && w.length > 6) w = w.slice(0, -4);
  else if (w.endsWith('ing') && w.length > 5 && /[aeiouy]/.test(w.slice(0, -3))) {
    w = w.slice(0, -3);
    if (w.length >= 4 && w[w.length - 1] === w[w.length - 2] && !/[lsz]/.test(w[w.length - 1]!)) {
      w = w.slice(0, -1);
    }
  } else if (w.endsWith('ed') && w.length > 4 && /[aeiouy]/.test(w.slice(0, -2))) {
    w = w.slice(0, -2);
    if (w.length >= 4 && w[w.length - 1] === w[w.length - 2] && !/[lsz]/.test(w[w.length - 1]!)) {
      w = w.slice(0, -1);
    }
  } else if (w.endsWith('er') && w.length > 5 && /[aeiouy]/.test(w.slice(0, -2))) {
    w = w.slice(0, -2);
  } else if (w.endsWith('ly') && w.length > 5) {
    w = w.slice(0, -2);
  }

  return w;
}

export function isStopword(token: string): boolean {
  const low = token.toLowerCase();
  return STOPWORDS_EN.has(low) || STOPWORDS_RU.has(low);
}

const stemMemo = new Map<string, string>();
const MAX_STEM_MEMO = 4096;

export function stemToken(token: string): string {
  const cached = stemMemo.get(token);
  if (cached !== undefined) return cached;
  const low = token.toLowerCase().replace(/ё/g, 'е');
  let out: string;
  if (/[а-я]/i.test(low)) out = stemRussian(low);
  else if (/[a-z]/i.test(low)) out = stemEnglish(low);
  else out = low;
  if (stemMemo.size >= MAX_STEM_MEMO) stemMemo.clear();
  stemMemo.set(token, out);
  return out;
}

export function tokenizeRaw(text: string): readonly string[] {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9_+#.-]+/gi, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[._-]+|[._-]+$/g, ''))
    .filter((t) => t.length >= 2);
}

/**
 * Tokenize + remove stopwords + stem for BM25F indexing and search.
 * Preserves compound identifier parts (e.g. `react-native` -> `react`, `native`).
 */
export function tokenizeAndStem(text: string): readonly string[] {
  const out: string[] = [];
  const rawTokens = tokenizeRaw(text);

  for (const raw of rawTokens) {
    if (isStopword(raw)) continue;
    const parts = raw.includes('-') || raw.includes('_') || raw.includes('.')
      ? [raw, ...raw.split(/[-_.]+/).filter((p) => p.length >= 2)]
      : [raw];

    for (const part of parts) {
      if (isStopword(part)) continue;
      const stemmed = stemToken(part);
      if (stemmed.length >= 2 && !isStopword(stemmed)) {
        out.push(stemmed);
      }
    }
  }

  return out;
}

export function detectPromptLanguage(prompt: string): 'ru' | 'en' {
  const cyrMatches = prompt.match(/[а-яё]/gi);
  const latMatches = prompt.match(/[a-z]/gi);
  const cyrCount = cyrMatches?.length ?? 0;
  const latCount = latMatches?.length ?? 0;
  if (cyrCount >= 2 && cyrCount >= latCount * 0.25) return 'ru';
  return 'en';
}
