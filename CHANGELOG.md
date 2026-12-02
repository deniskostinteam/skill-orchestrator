# Changelog

All notable changes to Skill Orchestrator are documented in this file.

## [2.0.0] - 2026-12-02

Complete security, architecture, and routing overhaul following the v1 external audit.

### Breaking Changes
- **Local-first default (`hint` mode):** Default routing mode changed from `smart_autopilot` (`agy`) to `hint` (`local` BM25F, zero network requests). Existing v1 configs with an explicitly configured external provider gently migrate to `rewrite`; legacy `agy` defaults migrate to `hint`/`local`.
- **On-demand Web UI only:** Removed `--auto-ui` auto-start from Antigravity MCP config and hooks, and removed the `open_web_ui` MCP tool. Start Web UI explicitly with `skill-orchestrator ui`.
- **Read-only MCP surface:** MCP server exposes only read-only catalog tools (`search_skills`, `get_skill`, `list_skills`, `orchestrator_status`) with `annotations.readOnlyHint: true`.
- **Workspace Trust Gate:** Workspace-local `SKILL.md` files are skipped until explicitly approved via `skill-orchestrator trust <dir>`.
- **Workspace-scoped hosts require `--workspace`:** `vscode` and `roo` installers now require explicit `--workspace <dir>` instead of writing into `process.cwd()`.

### Security (`S1–S14`)
- **Loopback authentication & CSRF (`S2`, `S14`):** Web UI requires single-use 5-minute `#ticket=` login even on `127.0.0.1`, sets signed `HttpOnly; SameSite=Strict` cookies, and validates `Origin`/`Host` + constant-time `x-orch-token`.
- **CSP & zero external CDNs (`S7`, `S13`):** Added strict `Content-Security-Policy` (`frame-ancestors 'none'`), `X-Frame-Options: DENY`, and replaced Google Fonts with native system fonts.
- **SSRF & credential lock (`S3`, `S8`, `S11`):** Socket-level DNS-pinning `safeHttpRequest` blocking private/loopback/CGNAT/metadata/`0.0.0.0/8`/`::/128`/`::ffff:*` with `maxRedirects: 0`; canonical HTTPS `baseURL` lock on standard providers; require re-entering `apiKey` when changing custom `baseURL`; Gemini keys sent exclusively via `x-goog-api-key` header.
- **Prompt injection & secret redaction (`S4`, `S5`, `S6`):** Canonical `fs.realpathSync` Workspace Trust Gate, secret redaction before any LLM call, and per-call nonce-tagged `<untrusted_prompt_${nonce}>` delimiters.
- **Session & daemon safety (`S9`, `S10`, `S12`):** Moved session files out of `/tmp` into `~/.cache/skill-orchestrator/sessions/` (`0700`/`0600`) with symlink guards; PID + `instanceId` health verification in `ui-daemon.json`; masked TTY key input in `init`; removed `POST /api/install-host` over HTTP.

### Routing, Core & Adapters
- **True BM25F + RU/EN Snowball stemmer + stopwords:** Replaces naive substring scoring; eliminates substring traps (`"build"` != `"ui"`, `"digit"` != `"git"`, `"планшет"` != `"план"`), achieves `1.00` `precision@3` / `1.00` `recall@5` across 64 bilingual eval queries and `2.82ms` `p95` on 500 skills.
- **BambooGap routing & cancellation protocol:** Emits compact `routingId` / `registryHash` hints, cancels stale skills from prior turns, separates `disable-model-invocation: true` skills (including bundled `/spec`) into `manualCommandHints`, and never duplicates the raw prompt.
- **Monotonic Stop Gate & Shell-Only Reactive Hints:** Uses `editSeq > verifySeq` and `lastStopGateTurnSeq < turnSeq` to prevent infinite stop loops, detects real project verification commands from `package.json`/`Cargo.toml`/`go.mod`/`pyproject.toml`/`Makefile`, and triggers reactive hints solely on non-zero shell exit codes.
- **Unified `HostAdapter` architecture:** Transactional `.bak` installs, `--dry-run`, byte-clean `uninstall`, `doctor`, and corrupt JSON refusal across Tier 1 verified hosts (`antigravity`, `claude-code`, `opencode`, `codex`, `cursor`, `vscode`) and Tier 2 experimental hosts (`cline`, `roo`). Cursor migrates from unsupported `beforeSubmitPrompt` context injection to `~/.cursor/mcp.json` + `.mdc` rule with automatic legacy hook cleanup.
- **Spec-compliant MCP server (`M1–M5`):** Silent on all notifications, dynamic `protocolVersion` negotiation (`2025-03-26` / `2024-11-05`), `readOnlyHint: true`, and 40 KB truncation cap on `get_skill`.
- **Full CLI (`node:util` `parseArgs`):** Added `uninstall`, `doctor`, `trust`/`untrust`, `changes`, `check`, `search`, `mcp-test`, `eval`, `bench`, `logs`, and `--dry-run`.

## [1.0.0] - 2026-12-01
- Initial release with hybrid LLM rewriter, Liquid Glass Web UI, Antigravity/Claude/Cursor/OpenCode/Codex/VS Code installers, and MCP server.
