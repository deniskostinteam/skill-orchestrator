import type { OrchestratorConfig, SkillIndex } from '../config/types.js';
import { loadSessionState, readTranscriptTail, saveSessionState } from './reactive.js';

export interface StopGateInput {
  readonly conversationId: string;
  readonly transcriptPath?: string;
  readonly terminationReason?: string;
  readonly continuationActive?: boolean;
}

export interface StopGateDecision {
  readonly decision: 'allow' | 'continue';
  readonly reason?: string;
}

const CODE_EDIT_PATTERN = /"(write_file|edit_file)"[^}]*"Path"\s*:\s*"[^"]+\.(ts|tsx|js|jsx|mjs|py|go|rs|java|kt|cs|rb|php|vue|svelte)"/i;
const VERIFICATION_PATTERN = /(npm test|node --test|pytest|cargo test|go test|tsc --noEmit|verification-before-completion|vitest|jest)/i;

export function evaluateStopGate(
  input: StopGateInput,
  config: OrchestratorConfig,
  index: SkillIndex,
): StopGateDecision {
  if (!config.stopGate) {
    return { decision: 'allow' };
  }
  if (input.continuationActive) {
    return { decision: 'allow' };
  }
  if (input.terminationReason && input.terminationReason !== 'NO_TOOL_CALL') {
    return { decision: 'allow' };
  }

  const state = loadSessionState(input.conversationId);
  if (state.stopGateTriggered || state.verified) {
    return { decision: 'allow' };
  }

  const tail = input.transcriptPath ? readTranscriptTail(input.transcriptPath, 32000).text : '';
  const hasCodeEdit = state.editedFiles.length > 0 || CODE_EDIT_PATTERN.test(tail);
  const hasVerification = VERIFICATION_PATTERN.test(tail);

  if (!hasCodeEdit || hasVerification) {
    return { decision: 'allow' };
  }

  saveSessionState({ ...state, stopGateTriggered: true });
  const verifySkill = index.skills.find((s) => s.name === 'verification-before-completion');
  const skillHint = verifySkill ? ` (см. ${verifySkill.path})` : '';

  return {
    decision: 'continue',
    reason: `[Skill Orchestrator Stop-Gate] В этом ходе были изменены файлы исходного кода, но проверка/тесты не обнаружены. Перед финальным ответом прогони сборку/тесты или проверку по правилам verification-before-completion${skillHint}.`,
  };
}
