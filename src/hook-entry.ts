// CRITICAL RECURSION GUARD:
// When this orchestrator invokes `agy -p` internally, SKILL_ORCHESTRATOR_INTERNAL=1 is set.
// Exit immediately with {} so child `agy` calls never re-enter hooks.
if (process.env.SKILL_ORCHESTRATOR_INTERNAL === '1') {
  process.stdout.write('{}\n');
  process.exit(0);
}

import { handleAntigravityHook, type AntigravityHookPayload } from './adapters/antigravity.js';
import { handleClaudeCursorHook, type ClaudeCursorHookPayload } from './adapters/claude-cursor.js';
import { readStdin, writeOut } from './utils/io.js';

function parseHostArg(argv: readonly string[]): string {
  const idx = argv.indexOf('--host');
  if (idx !== -1 && argv[idx + 1]) {
    return argv[idx + 1]!;
  }
  return 'antigravity';
}

async function main(): Promise<void> {
  try {
    const host = parseHostArg(process.argv.slice(2));
    const raw = await readStdin();
    if (!raw.trim()) {
      writeOut('{}');
      return;
    }

    const payload = JSON.parse(raw) as Record<string, unknown>;
    const response =
      host === 'antigravity'
        ? await handleAntigravityHook(payload as AntigravityHookPayload)
        : await handleClaudeCursorHook(payload as ClaudeCursorHookPayload);

    writeOut(JSON.stringify(response));
  } catch {
    // Fail-open so a hook error never blocks the user's chat loop
    writeOut('{}');
  }
}

void main();
