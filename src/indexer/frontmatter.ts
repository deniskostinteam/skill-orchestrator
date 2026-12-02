export interface ParsedFrontmatter {
  readonly data: Readonly<Record<string, unknown>>;
  readonly body: string;
}

function stripInlineComment(value: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && value[i - 1] !== '\\') {
      inDouble = !inDouble;
    } else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(value[i - 1] ?? ''))) {
      return value.slice(0, i).trim();
    }
  }
  return value.trim();
}

function parseScalar(raw: string): unknown {
  const cleaned = stripInlineComment(raw);
  if (cleaned === '' || cleaned === 'null' || cleaned === '~') return null;
  if (cleaned === 'true') return true;
  if (cleaned === 'false') return false;

  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    const quote = cleaned[0];
    const inner = cleaned.slice(1, -1);
    if (quote === '"') {
      return inner
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    }
    return inner.replace(/''/g, "'");
  }

  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    const inner = cleaned.slice(1, -1).trim();
    if (!inner) return [];
    const items: unknown[] = [];
    let current = '';
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < inner.length; i += 1) {
      const ch = inner[i]!;
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle && inner[i - 1] !== '\\') inDouble = !inDouble;
      if (ch === ',' && !inSingle && !inDouble) {
        if (current.trim()) items.push(parseScalar(current));
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim()) items.push(parseScalar(current));
    return items;
  }

  if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }

  return cleaned;
}

function countIndent(line: string): number {
  let count = 0;
  while (count < line.length && line[count] === ' ') count += 1;
  return count;
}

/**
 * Zero-dependency YAML frontmatter subset parser supporting:
 * - quoted strings with colons/quotes/escapes
 * - multiline block scalars (`|`, `|-`, `>`, `>-`)
 * - inline `[a, b]` and block `- item` lists
 * - booleans, numbers, comments
 */
export function parseFrontmatter(content: string): ParsedFrontmatter {
  const normalized = content.replace(/^\uFEFF/, '');
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!match?.[1]) {
    return { data: {}, body: normalized };
  }

  const lines = match[1].split(/\r?\n/);
  const data: Record<string, unknown> = {};
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      i += 1;
      continue;
    }

    const keyMatch = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (!keyMatch?.[1]) {
      i += 1;
      continue;
    }

    const key = keyMatch[1];
    const rawRest = (keyMatch[2] ?? '').trim();

    if (rawRest === '|' || rawRest === '|-' || rawRest === '|+' || rawRest === '>' || rawRest === '>-' || rawRest === '>+') {
      const folded = rawRest.startsWith('>');
      i += 1;
      const blockLines: string[] = [];
      let baseIndent = -1;
      while (i < lines.length) {
        const nextLine = lines[i]!;
        if (nextLine.trim() === '') {
          blockLines.push('');
          i += 1;
          continue;
        }
        const indent = countIndent(nextLine);
        if (indent === 0) break;
        if (baseIndent < 0) baseIndent = indent;
        blockLines.push(nextLine.slice(Math.min(baseIndent, indent)));
        i += 1;
      }
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
        blockLines.pop();
      }
      data[key] = folded
        ? blockLines.join(' ').replace(/\s+/g, ' ').trim()
        : blockLines.join('\n').trim();
      continue;
    }

    if (rawRest === '') {
      // Peek ahead for block list or indented continuation text
      i += 1;
      const listItems: unknown[] = [];
      const contLines: string[] = [];
      while (i < lines.length) {
        const nextLine = lines[i]!;
        if (nextLine.trim() === '' || nextLine.trim().startsWith('#')) {
          i += 1;
          continue;
        }
        const indent = countIndent(nextLine);
        if (indent === 0) break;
        const itemMatch = nextLine.trim().match(/^-\s+(.*)$/);
        if (itemMatch?.[1] !== undefined) {
          listItems.push(parseScalar(itemMatch[1]));
        } else {
          contLines.push(nextLine.trim());
        }
        i += 1;
      }
      if (listItems.length > 0) {
        data[key] = listItems;
      } else if (contLines.length > 0) {
        data[key] = contLines.join(' ');
      } else {
        data[key] = '';
      }
      continue;
    }

    data[key] = parseScalar(rawRest);
    i += 1;
  }

  return {
    data,
    body: match[2] ?? '',
  };
}

export function asString(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return '';
}

export function asBoolean(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    if (low === 'true' || low === 'yes' || low === '1') return true;
    if (low === 'false' || low === 'no' || low === '0') return false;
  }
  return fallback;
}

export function asNumber(val: unknown, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val.trim());
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

export function asStringList(val: unknown): readonly string[] {
  if (Array.isArray(val)) {
    return Array.from(
      new Set(
        val
          .map((x) => asString(x))
          .filter((s) => s.length > 0),
      ),
    );
  }
  if (typeof val === 'string' && val.trim()) {
    return Array.from(
      new Set(
        val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
  }
  return [];
}
