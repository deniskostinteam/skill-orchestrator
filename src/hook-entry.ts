import { getAdapter } from './adapters/registry.js';
import type { HostAdapter, OrchestratorOutput } from './adapters/types.js';
import { loadConfig } from './config/store.js';
import { evaluateReactiveShellError } from './core/reactive.js';
import { formatAdditionalContext, formatUserMessageCard, orchestratePrompt } from './core/rewriter.js';
import {
  appendDiagLog,
  pruneOldSessions,
  recordCodeEdit,
  recordVerificationRun,
} from './core/session-store.js';
import { evaluateStopGate, isCodeFilePath, isVerificationCommand } from './core/stop-gate.js';
import { loadOrBuildSkillIndex } from './indexer/scanner.js';
import { readStdin, writeOut } from './utils/io.js';

function writeJsonStdout(obj: Record<string, unknown>): void {
  writeOut(JSON.stringify(obj));
}

function parseHostFlag(argv: readonly string[]): string {
  const idx = argv.indexOf('--host');
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1]!;
  const eq = argv.find((a) => a.startsWith('--host='));
  if (eq) return eq.slice('--host='.length);
  return 'antigravity';
}

export async function handleHookPayload(
  rawPayload: Record<string, unknown>,
  adapter: HostAdapter,
  options?: { readonly configPath?: string; readonly sessionsDir?: string; readonly homeDir?: string },
): Promise<Record<string, unknown>> {
  const config = loadConfig(options?.configPath);
  if (config.mode === 'off') return {};

  const event = adapter.parseEvent(rawPayload);
  if (event.kind === 'unknown') return {};

  if (event.kind === 'session_start') {
    pruneOldSessions(options?.sessionsDir);
    loadOrBuildSkillIndex({
      homeDir: options?.homeDir,
      workspacePaths: event.workspacePaths,
      trustedWorkspaces: config.trustedWorkspaces,
    });
    return {};
  }

  const index = loadOrBuildSkillIndex({
    homeDir: options?.homeDir,
    workspacePaths: event.workspacePaths,
    trustedWorkspaces: config.trustedWorkspaces,
  });

  if (event.kind === 'user_prompt') {
    const result = await orchestratePrompt(event.prompt, config, index, {
      conversationId: event.conversationId,
      workspacePaths: event.workspacePaths,
      sessionsDir: options?.sessionsDir,
    });

    const additionalContext = formatAdditionalContext(result, config);
    const userMessage = config.showUserCard ? formatUserMessageCard(result) : undefined;
    const out: OrchestratorOutput = {
      ...(additionalContext ? { additionalContext } : {}),
      ...(userMessage ? { userMessage } : {}),
    };
    return adapter.formatOutput(event, out);
  }

  if (event.kind === 'post_tool_use') {
    if (event.tool === 'edit' && event.editedFiles && event.editedFiles.length > 0) {
      const codeFiles = event.editedFiles.filter(isCodeFilePath);
      if (codeFiles.length > 0) {
        recordCodeEdit(event.conversationId, codeFiles, options?.sessionsDir);
      }
      return {};
    }

    if (event.tool === 'shell') {
      if (event.command && event.exitCode === 0 && isVerificationCommand(event.command)) {
        recordVerificationRun(event.conversationId, options?.sessionsDir);
        return {};
      }

      if (event.exitCode !== undefined && event.exitCode !== 0) {
        const advice = evaluateReactiveShellError(
          {
            conversationId: event.conversationId,
            toolName: 'shell',
            exitCode: event.exitCode,
            command: event.command,
            outputSnippet: event.outputSnippet,
            sessionsDir: options?.sessionsDir,
          },
          config,
          index,
        );
        if (advice.shouldInject) {
          return adapter.formatOutput(event, { additionalContext: advice.additionalContext });
        }
      }
    }
    return {};
  }

  if (event.kind === 'stop') {
    const decision = evaluateStopGate(
      {
        conversationId: event.conversationId,
        workspacePath: event.workspacePaths[0],
        sessionsDir: options?.sessionsDir,
      },
      config,
      index,
    );
    if (decision.shouldBlock && decision.systemMessage) {
      return adapter.formatOutput(event, {
        blockStop: true,
        stopReason: decision.systemMessage,
      });
    }
    return {};
  }

  return {};
}

async function main(): Promise<void> {
  try {
    const host = parseHostFlag(process.argv.slice(2));
    const adapter = getAdapter(host);
    const rawText = await readStdin();
    if (!rawText.trim()) {
      writeJsonStdout({});
      return;
    }
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const response = await handleHookPayload(parsed, adapter);
    writeJsonStdout(response);
  } catch (err) {
    appendDiagLog({
      level: 'error',
      component: 'hook-entry',
      event: 'hook_exception',
      detail: err instanceof Error ? err.message : String(err),
    });
    writeJsonStdout({});
  }
}

const isEntrypoint =
  process.argv[1]?.endsWith('hook.js') ||
  process.argv[1]?.endsWith('hook-entry.js') ||
  process.argv[1]?.endsWith('hook-entry.ts');
if (isEntrypoint) {
  void main();
}
