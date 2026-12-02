import { randomBytes } from 'node:crypto';

const SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]'],
  [/\b(sk-(?:proj-|ant-|or-)?[A-Za-z0-9_-]{16,})\b/g, '[REDACTED_API_KEY]'],
  [/\b(AIza[0-9A-Za-z_-]{20,})\b/g, '[REDACTED_GOOGLE_KEY]'],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[REDACTED_GITHUB_TOKEN]'],
  [/\b(xox[baprs]-[A-Za-z0-9-]{16,})\b/g, '[REDACTED_SLACK_TOKEN]'],
  [/\b(gsk_[A-Za-z0-9]{20,})\b/g, '[REDACTED_GROQ_KEY]'],
  [/\b(AKIA[0-9A-Z]{16})\b/g, '[REDACTED_AWS_KEY]'],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/-]{16,}=*/gi, '$1[REDACTED_TOKEN]'],
  [/(https?:\/\/)([^:@\s/]+):([^@\s/]+)@/gi, '$1[REDACTED_USER]:[REDACTED_PASS]@'],
  [
    /((?:api[_-]?key|secret|token|password|passwd|access[_-]?token)\s*[:=]\s*["']?)([A-Za-z0-9._~+/=-]{12,})(["']?)/gi,
    '$1[REDACTED]$3',
  ],
];

export function redactSecrets(input: string): string {
  let out = input;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function redactLocalHomePaths(input: string, homeDir: string): string {
  if (!homeDir || homeDir.length < 2) return input;
  return input.split(homeDir).join('~');
}

export function generateTagNonce(): string {
  return randomBytes(6).toString('hex');
}

export function wrapUntrustedBlock(tagBase: string, content: string, nonce: string): string {
  const tagName = `${tagBase}_${nonce}`;
  const closeRe = new RegExp(`</\\s*${tagBase}(?:_[a-f0-9]+)?\\s*>`, 'gi');
  const escaped = content.replace(closeRe, '[escaped_tag]');
  return `<${tagName}>\n${escaped}\n</${tagName}>`;
}
