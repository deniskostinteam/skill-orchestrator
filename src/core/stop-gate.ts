import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OrchestratorConfig, SkillIndex } from '../config/types.js';
import { loadSessionState, saveSessionState } from './session-store.js';

export interface StopGateInput {
  readonly conversationId: string;
  readonly workspacePath?: string;
  readonly sessionsDir?: string;
}

export interface StopGateDecision {
  readonly shouldBlock: boolean;
  readonly reason: string;
  readonly systemMessage?: string;
  readonly suggestedCommands: readonly string[];
}

const CODE_FILE_EXT_RX = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|swift|rb|php|cs|cpp|c|h|hpp|vue|svelte|sql|sh)$/i;
const VERIFY_CMD_RX = /\b(npm\s+test|npm\s+run\s+(test|build|typecheck|lint|check)|pnpm\s+(test|build|lint)|yarn\s+(test|build|lint)|vitest|jest|pytest|cargo\s+(test|check|build)|go\s+(test|vet|build)|tsc\b|eslint\b|ruff\b|mypy\b|make\s+(test|check|build)|phpunit|dotnet\s+test|gradle\s+test|mvn\s+test)\b/i;

export function isCodeFilePath(filePath: string): boolean {
  return CODE_FILE_EXT_RX.test(filePath.trim());
}

export function isVerificationCommand(command: string): boolean {
  return VERIFY_CMD_RX.test(command.trim());
}

/**
 * Inspects workspace build manifests to suggest concrete, real verification commands.
 */
export function detectProjectVerifyCommands(workspacePath?: string): readonly string[] {
  if (!workspacePath || !existsSync(workspacePath)) return [];
  const cmds: string[] = [];

  const pkgPath = join(workspacePath, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
        scripts?: Record<string, string>;
      };
      const scripts = pkg.scripts ?? {};
      if (scripts.typecheck) cmds.push('npm run typecheck');
      if (scripts.lint) cmds.push('npm run lint');
      if (scripts.test && !scripts.test.includes('no test specified')) cmds.push('npm test');
      else if (scripts.build) cmds.push('npm run build');
    } catch {
      // Ignore malformed package.json
    }
  }

  if (cmds.length === 0 && existsSync(join(workspacePath, 'Cargo.toml'))) {
    cmds.push('cargo test');
  }
  if (cmds.length === 0 && existsSync(join(workspacePath, 'go.mod'))) {
    cmds.push('go test ./...');
  }
  if (cmds.length === 0 && (existsSync(join(workspacePath, 'pyproject.toml')) || existsSync(join(workspacePath, 'pytest.ini')))) {
    cmds.push('pytest');
  }
  if (cmds.length === 0 && existsSync(join(workspacePath, 'Makefile'))) {
    try {
      const mk = readFileSync(join(workspacePath, 'Makefile'), 'utf8');
      if (/^test\s*:/m.test(mk)) cmds.push('make test');
      else if (/^check\s*:/m.test(mk)) cmds.push('make check');
    } catch {
      // Ignore unreadable Makefile
    }
  }

  return cmds.slice(0, 3);
}

/**
 * Monotonic sequence Stop Gate:
 * - Blocks ONLY if code files were edited after the last verification run (`editSeq > verifySeq`)
 * - Blocks at most once per turn (`lastStopGateTurnSeq < turnSeq`) to prevent infinite stop loops
 * - Suggests real workspace verification commands and only references verification skill if present in index
 */
export function evaluateStopGate(
  input: StopGateInput,
  config: OrchestratorConfig,
  index: SkillIndex,
): StopGateDecision {
  if (!config.stopGate || config.mode === 'off') {
    return { shouldBlock: false, reason: 'disabled', suggestedCommands: [] };
  }

  const session = loadSessionState(input.conversationId, input.sessionsDir);

  if (session.editSeq === 0 || session.editSeq <= session.verifySeq) {
    return { shouldBlock: false, reason: 'verified-or-no-edits', suggestedCommands: [] };
  }

  if (session.lastStopGateTurnSeq >= session.turnSeq) {
    return { shouldBlock: false, reason: 'already-prompted-this-turn', suggestedCommands: [] };
  }

  const suggestedCommands = detectProjectVerifyCommands(input.workspacePath);
  const verifySkill = index.skills.find(
    (s) => s.name === 'verification-before-completion' && !s.manualOnly && s.lifecycle !== 'deprecated',
  );

  saveSessionState(
    {
      ...session,
      lastStopGateTurnSeq: session.turnSeq,
    },
    input.sessionsDir,
  );

  const editedPreview = session.editedFiles.slice(-5).join(', ');
  const parts = [
    `[Skill Orchestrator | Stop Gate] Code files were modified (${editedPreview || 'recent edits'}) without a subsequent verification run.`,
  ];
  if (suggestedCommands.length > 0) {
    parts.push(`Suggested checks: ${suggestedCommands.join(' && ')}`);
  } else {
    parts.push('Run the project test, typecheck, or build command before completing.');
  }
  if (verifySkill) {
    parts.push(`Reference skill: ${verifySkill.name} (${verifySkill.path})`);
  }

  return {
    shouldBlock: true,
    reason: 'unverified-code-edits',
    systemMessage: parts.join('\n'),
    suggestedCommands,
  };
}
